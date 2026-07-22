#!/usr/bin/env python3
"""
QuarkfanTools browser-use runner.

The Electron main process owns authorization, Provider selection and task
serialization. This runner only executes an already-approved browser-use task
inside the embedded arm64 Python runtime and writes a small JSON result.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import pathlib
import shutil
import sys
import types
import urllib.error
import urllib.request
import traceback
from datetime import UTC, datetime
from typing import Any


def disable_display_detection() -> None:
	"""Avoid AppKit/screeninfo aborts when the runner starts without GUI context."""
	appkit = types.ModuleType("AppKit")

	class NSScreen:
		@staticmethod
		def mainScreen():
			raise RuntimeError("display detection disabled by QuarkfanTools")

	appkit.NSScreen = NSScreen
	sys.modules["AppKit"] = appkit

	screeninfo = types.ModuleType("screeninfo")
	screeninfo.get_monitors = lambda: (_ for _ in ()).throw(RuntimeError("display detection disabled by QuarkfanTools"))
	sys.modules["screeninfo"] = screeninfo


def safe_text(value: Any) -> str:
	return "" if value is None else str(value)


def build_task_text(task: dict[str, Any]) -> str:
	goal = safe_text(task.get("goal")).strip()
	start_url = safe_text(task.get("startUrl")).strip()
	locale = safe_text(task.get("locale")).strip() or "zh-CN"
	language_instruction = "默认使用中文界面和中文回答；如果页面支持多语言，优先选择或保持简体中文。除非用户明确要求其他语言，最终结果也必须使用中文。"
	if task_requires_external_auth(task):
		auth_instruction = "遇到二维码、扫码登录、OAuth、SSO、企业微信登录等外部人工认证页面时，只需停留在该页面并确保截图可见，然后说明正在等待用户扫码或完成外部认证。"
	else:
		auth_instruction = "如果页面是账号密码、短信码或当前页面验证码登录，不要当成扫码等待；应按用户当次提供的凭据和当前页面可见验证码继续登录，无法识别验证码时再请求用户输入验证码。"
	delivery_instruction = (
		"只操作目标网页本身。不要登录、打开或操作飞书/Lark/即时通讯工具，不要尝试通过飞书发送截图、PDF、文件或消息；"
		"QuarkfanTools Runtime 会在浏览器任务结束后负责把二维码截图、操作视频和文字结果回复给用户。"
		f"{auth_instruction}"
		"不要把页面截图另存为 PDF，除非用户明确要求 PDF。"
	)
	approval_instruction = (
		"涉及提交、保存、确认、付款、删除、发布、权限/角色/会员等级变更、导出敏感数据等敏感动作时，"
		"必须在点击最终按钮前暂停，先截图并在最终结果中明确写出“等待Owner确认后，将执行：...”以及关键字段；"
		"不要自行点击最终确认/提交/保存按钮。Owner 通过后的继续动作会由 QuarkfanTools Runtime 复用当前浏览器会话执行。"
	)
	if task.get("approvalContinuation"):
		approval_instruction = (
			"这是 Owner 已通过后的继续任务。Owner 已允许继续执行上一轮暂停的敏感动作，请围绕用户原始目标完成任务。"
			"优先复用当前标签页和已登录状态；如果当前页面已经变化、表单丢失或需要重新定位，可以在同一浏览器会话内恢复路径、重新搜索或重新填写，直到完成原始目标。"
			"不要再次要求 Owner 确认同一个已批准动作；如果出现新的、超出上一轮批准范围的敏感动作，才需要再次暂停说明。"
			"完成后截图记录页面提示、关键结果和最终状态，并用中文返回。"
		)
	goal_text = f"{goal}\n\n{language_instruction}\n{delivery_instruction}\n{approval_instruction}\nLocale: {locale}"
	if start_url and not task.get("approvalContinuation"):
		return f"Open {start_url}. Then complete this task: {goal_text}"
	return goal_text


def is_manual_auth_wait_task(task: dict[str, Any]) -> bool:
	if task.get("manualAuthContinuation"):
		return False
	flow = task_authentication_flow(task)
	if flow:
		return flow == "external-wait" and task.get("keepAlive") is True
	if task.get("requiresExternalAuth") is False:
		return False
	if task.get("requiresExternalAuth") is True:
		return task.get("keepAlive") is True
	type_decision = authentication_type_requires_external_auth(safe_text(task.get("authenticationType")))
	if type_decision is False:
		return False
	if type_decision is True:
		return task.get("keepAlive") is True
	text = "\n".join([
		safe_text(task.get("goal")),
		safe_text(task.get("startUrl")),
	])
	if "用户已确认上一轮扫码/人工认证完成" in text:
		return False
	if "用户已确认" in text and any(keyword in text for keyword in ["扫码", "认证", "登录"]):
		return False
	if not task.get("keepAlive"):
		return False
	return any(keyword in text for keyword in [
		"二维码",
		"扫码",
		"企业微信登录",
		"微信登录",
		"OAuth",
		"SSO",
		"qr",
		"oauth",
		"sso",
	])


def task_requires_external_auth(task: dict[str, Any]) -> bool:
	flow = task_authentication_flow(task)
	if flow:
		return flow == "external-wait"
	if task.get("requiresExternalAuth") is True:
		return True
	if task.get("requiresExternalAuth") is False:
		return False
	type_decision = authentication_type_requires_external_auth(safe_text(task.get("authenticationType")))
	if type_decision is not None:
		return type_decision
	return is_manual_auth_wait_task({**task, "keepAlive": True})


def task_authentication_flow(task: dict[str, Any]) -> str:
	flow = safe_text(task.get("authenticationFlow")).strip().lower()
	if flow in {"none", "external-wait", "credential-login", "captcha-assisted", "otp-assisted", "manual-input", "custom"}:
		return flow
	derived = authentication_type_flow(safe_text(task.get("authenticationType")))
	if derived:
		return derived
	return ""


def authentication_type_requires_external_auth(authentication_type: str) -> bool | None:
	flow = authentication_type_flow(authentication_type)
	if flow:
		return flow == "external-wait"
	return None


def authentication_type_flow(authentication_type: str) -> str:
	normalized = authentication_type.strip().lower()
	if not normalized:
		return ""
	if any(keyword in normalized for keyword in ["qr", "scan", "oauth", "sso", "saml", "external", "wecom", "wechat", "企业微信", "微信"]):
		return "external-wait"
	if any(keyword in normalized for keyword in ["captcha", "验证码"]):
		return "captcha-assisted"
	if any(keyword in normalized for keyword in ["sms", "otp", "totp", "mfa", "2fa", "短信", "动态码", "一次性"]):
		return "otp-assisted"
	if any(keyword in normalized for keyword in ["manual", "人工输入", "用户输入"]):
		return "manual-input"
	if any(keyword in normalized for keyword in ["username", "password", "credential", "账号", "密码"]):
		return "credential-login"
	return ""


def is_logged_in_page_state(current_url: str, current_title: str) -> bool:
	text = f"{current_url}\n{current_title}".lower()
	if not text.strip():
		return False
	return any(keyword in text for keyword in [
		"/welcome",
		"dashboard",
		"console",
		"home",
		"工作台",
		"首页",
		"控制台",
		"管理后台",
	])


def provider_api_key(provider: dict[str, Any]) -> str:
	api_key_env = safe_text(provider.get("apiKeyEnv")).strip()
	return os.environ.get(api_key_env) if api_key_env else ""


def build_llm(provider: dict[str, Any]):
	mode = safe_text(provider.get("compatibilityMode")).strip() or "anthropic"
	api_key = provider_api_key(provider)
	if not api_key:
		raise RuntimeError(f"missing model provider API key env: {provider.get('apiKeyEnv') or '(empty)'}")
	if mode == "openai":
		from browser_use import ChatOpenAI

		return ChatOpenAI(
			model=safe_text(provider.get("model")),
			api_key=api_key,
			base_url=safe_text(provider.get("baseUrl")) or None,
		)

	from browser_use import ChatAnthropic

	return ChatAnthropic(
		model=safe_text(provider.get("model")),
		api_key=api_key,
		base_url=safe_text(provider.get("baseUrl")) or None,
	)


def configure_environment(runtime_root: pathlib.Path) -> None:
	runtime_home = runtime_root / "browser-use-home"
	os.environ.setdefault("BH_HOME", str(runtime_home / "browser-harness"))
	os.environ.setdefault("BROWSER_USE_CONFIG_DIR", str(runtime_home / "browseruse"))
	os.environ.setdefault("XDG_CACHE_HOME", str(runtime_home / "cache"))
	os.environ.setdefault("ANONYMIZED_TELEMETRY", "false")
	os.environ.setdefault("BROWSER_USE_CLOUD_SYNC", "false")
	os.environ.setdefault("BROWSER_USE_VERSION_CHECK", "false")
	os.environ.setdefault("BROWSER_USE_DISABLE_EXTENSIONS", "1")
	os.environ.setdefault("BROWSER_USE_LOGGING_LEVEL", "info")
	os.environ.setdefault("TIMEOUT_BrowserStartEvent", "120")
	os.environ.setdefault("TIMEOUT_BrowserLaunchEvent", "90")
	os.environ.setdefault("TIMEOUT_BrowserConnectedEvent", "60")
	os.environ.setdefault("QFT_BROWSER_CDP_START_TIMEOUT", "75")


def copy_last_screenshot(history: Any, artifacts_dir: pathlib.Path) -> list[dict[str, str]]:
	try:
		candidates = history.screenshot_paths(return_none_if_not_screenshot=False)
	except Exception:
		return []
	screenshots: list[dict[str, str]] = []
	for index, item in enumerate([path for path in candidates if path], start=1):
		source = pathlib.Path(item)
		if not source.exists():
			continue
		target = artifacts_dir / f"screenshot-{index}.png"
		shutil.copyfile(source, target)
		screenshots.append({"type": "step", "path": str(target), "caption": f"步骤截图 {index}"})
	if screenshots:
		final = artifacts_dir / "final.png"
		shutil.copyfile(screenshots[-1]["path"], final)
		screenshots.append({"type": "final", "path": str(final), "caption": "最终截图"})
	return screenshots


async def capture_browser_screenshot(browser_session: Any, artifacts_dir: pathlib.Path, name: str, caption: str, screenshot_type: str) -> dict[str, str] | None:
	try:
		target = artifacts_dir / name
		await browser_session.take_screenshot(path=str(target), full_page=False)
		if target.exists():
			return {"type": screenshot_type, "path": str(target), "caption": caption}
	except Exception:
		return None
	return None


def summarize_steps(history: Any) -> list[str]:
	steps: list[str] = []
	try:
		items = getattr(history, "history", [])
		for index, item in enumerate(items, start=1):
			model_output = getattr(item, "model_output", None)
			next_goal = safe_text(getattr(model_output, "next_goal", "")).strip() if model_output else ""
			if next_goal:
				steps.append(f"Step {index}: {next_goal}")
	except Exception:
		return steps
	return steps


def history_values(history: Any, method_name: str) -> list[str]:
	try:
		method = getattr(history, method_name, None)
		if not callable(method):
			return []
		return [safe_text(item).strip() for item in method() if safe_text(item).strip()]
	except Exception:
		return []


def safe_session_key(value: Any) -> str:
	text = safe_text(value).strip()
	return "".join(ch if ch.isalnum() or ch in "._-" else "-" for ch in text)[:96] or "browser-session"


def read_json(path: pathlib.Path) -> dict[str, Any]:
	try:
		return json.loads(path.read_text(encoding="utf-8"))
	except Exception:
		return {}


def cdp_is_alive(cdp_url: str) -> bool:
	if not cdp_url:
		return False
	version_url = cdp_url
	if version_url.startswith("ws://"):
		version_url = "http://" + version_url[len("ws://"):]
	if version_url.startswith("wss://"):
		version_url = "https://" + version_url[len("wss://"):]
	if not version_url.endswith("/json/version"):
		version_url = version_url.split("/devtools/browser/", 1)[0].rstrip("/") + "/json/version"
	try:
		with urllib.request.urlopen(version_url, timeout=1.5) as response:
			return response.status == 200
	except (urllib.error.URLError, TimeoutError, ValueError):
		return False


def process_is_alive(pid: Any) -> bool:
	try:
		import psutil

		process = psutil.Process(int(pid))
		return process.is_running() and process.status() != psutil.STATUS_ZOMBIE
	except Exception:
		return False


def terminate_stale_browser(pid: Any) -> None:
	try:
		import psutil

		process = psutil.Process(int(pid))
		if not process.is_running():
			return
		process.terminate()
		try:
			process.wait(timeout=5)
		except psutil.TimeoutExpired:
			process.kill()
	except Exception:
		return


def browser_process_pid(browser_session: Any) -> int | None:
	try:
		watchdog = getattr(browser_session, "_local_browser_watchdog", None)
		process = getattr(watchdog, "_subprocess", None)
		pid = getattr(process, "pid", None)
		return int(pid) if pid else None
	except Exception:
		return None


def chrome_executable_path() -> str:
	candidates = [
		pathlib.Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
		pathlib.Path.home() / "Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
	]
	for candidate in candidates:
		if candidate.exists():
			return str(candidate)
	return ""


def chrome_profile_selection(executable_path: str) -> dict[str, str]:
	try:
		from browser_use.browser.chrome import get_chrome_profile_path, list_chrome_profiles

		user_data_dir = safe_text(get_chrome_profile_path(None, executable_path=executable_path)).strip()
		profiles = list_chrome_profiles()
	except Exception:
		user_data_dir = str(pathlib.Path.home() / "Library" / "Application Support" / "Google" / "Chrome")
		profiles = []
	profile = next((item for item in profiles if item.get("directory") == "Default"), profiles[0] if profiles else {})
	profile_directory = safe_text(profile.get("directory")).strip() or "Default"
	profile_name = safe_text(profile.get("name")).strip() or profile_directory
	return {
		"userDataDir": user_data_dir,
		"profileDirectory": profile_directory,
		"profileName": profile_name,
	}


def is_managed_browser_agent_profile(path_value: Any) -> bool:
	path_text = safe_text(path_value).strip().replace("\\", "/")
	return "/.browser-agent-sessions/" in path_text


def patch_browser_profile_copy_for_managed_sessions(BrowserProfile: Any) -> None:
	original = getattr(BrowserProfile, "_copy_profile", None)
	if not callable(original) or getattr(BrowserProfile, "_qft_managed_profile_patch", False):
		return

	def _copy_profile(self: Any) -> None:
		if is_managed_browser_agent_profile(getattr(self, "user_data_dir", None)):
			return
		return original(self)

	setattr(BrowserProfile, "_copy_profile", _copy_profile)
	setattr(BrowserProfile, "_qft_managed_profile_patch", True)


def patch_local_browser_start_timeout() -> None:
	try:
		from browser_use.browser.watchdogs.local_browser_watchdog import LocalBrowserWatchdog
	except Exception:
		return
	original = getattr(LocalBrowserWatchdog, "_wait_for_cdp_url", None)
	if not callable(original) or getattr(LocalBrowserWatchdog, "_qft_cdp_timeout_patch", False):
		return

	async def _wait_for_cdp_url(port: int, timeout: float = 30) -> str:
		try:
			configured = float(os.environ.get("QFT_BROWSER_CDP_START_TIMEOUT", "75"))
		except ValueError:
			configured = 75.0
		return await original(port, timeout=max(timeout, configured))

	setattr(LocalBrowserWatchdog, "_wait_for_cdp_url", staticmethod(_wait_for_cdp_url))
	setattr(LocalBrowserWatchdog, "_qft_cdp_timeout_patch", True)


async def run_task(request: dict[str, Any], output_path: pathlib.Path) -> int:
	task = request.get("task") if isinstance(request.get("task"), dict) else {}
	provider = request.get("modelProvider") if isinstance(request.get("modelProvider"), dict) else {}
	artifacts_dir = pathlib.Path(request.get("artifactsDir") or output_path.parent)
	session = request.get("session") if isinstance(request.get("session"), dict) else {}
	keep_alive_expires_at = safe_text(request.get("keepAliveExpiresAt")).strip()
	session_key = safe_session_key(session.get("key") or "browser-session")
	session_root = pathlib.Path(session.get("root") or (artifacts_dir.parent / "sessions" / session_key))
	session_profile_dir = session_root / "profile"
	session_metadata_path = session_root / "session.json"
	persist_session = session.get("persist") is not False
	keep_alive = task.get("keepAlive") is True
	artifacts_dir.mkdir(parents=True, exist_ok=True)
	session_root.mkdir(parents=True, exist_ok=True)
	if persist_session:
		session_profile_dir.mkdir(parents=True, exist_ok=True)
	configure_environment(session_root if persist_session else artifacts_dir)
	disable_display_detection()

	browser_session = None
	try:
		from browser_use import Agent
		from browser_use.browser import BrowserProfile, BrowserSession

		patch_browser_profile_copy_for_managed_sessions(BrowserProfile)
		patch_local_browser_start_timeout()
		llm = build_llm(provider)
		browser_mode = safe_text(task.get("browserMode")) or "isolated"
		if browser_mode not in {"isolated", "managed-browser", "user-chrome"}:
			browser_mode = "isolated"
		headless = browser_mode == "isolated"
		browser_executable = chrome_executable_path()
		if not browser_executable:
			raise RuntimeError("未找到可用 Google Chrome。Browser Agent 默认依赖用户本机安装 Chrome；请先安装 Google Chrome 后重试。")
		chrome_profile = chrome_profile_selection(browser_executable) if browser_mode == "user-chrome" else {}
		if browser_mode == "user-chrome" and not chrome_profile.get("userDataDir"):
			raise RuntimeError("未找到用户 Chrome profile 目录。请确认已安装并至少启动过一次 Google Chrome。")
		session_metadata = read_json(session_metadata_path)
		cdp_url = safe_text(session_metadata.get("cdpUrl")).strip()
		stale_pid = session_metadata.get("pid")
		cdp_alive = cdp_is_alive(cdp_url)
		metadata_browser_mode = safe_text(session_metadata.get("browserMode")).strip()
		if metadata_browser_mode and metadata_browser_mode != browser_mode:
			cdp_alive = False
		if persist_session and not cdp_alive and process_is_alive(stale_pid):
			terminate_stale_browser(stale_pid)
		browser_args = [
			"--no-first-run",
			"--no-default-browser-check",
			"--lang=zh-CN",
		]
		if browser_mode == "isolated":
			browser_args = [
				"--disable-extensions",
				"--disable-gpu",
				*browser_args,
			]
		elif browser_mode == "managed-browser":
			browser_args = [
				"--disable-extensions",
				*browser_args,
			]
		profile_kwargs: dict[str, Any] = {
			"headless": headless,
			"keep_alive": keep_alive,
			"enable_default_extensions": False,
			"viewport": {"width": 1280, "height": 800},
			"window_size": {"width": 1280, "height": 800},
			"args": browser_args,
		}
		profile_kwargs["executable_path"] = browser_executable
		if persist_session and cdp_alive:
			profile_kwargs = {
				"cdp_url": cdp_url,
				"keep_alive": keep_alive,
				"viewport": {"width": 1280, "height": 800},
				"window_size": {"width": 1280, "height": 800},
			}
		elif browser_mode == "user-chrome":
			profile_kwargs["user_data_dir"] = chrome_profile["userDataDir"]
			profile_kwargs["profile_directory"] = chrome_profile["profileDirectory"]
		elif browser_mode in {"isolated", "managed-browser"} and persist_session:
			profile_kwargs["user_data_dir"] = str(session_profile_dir)
		elif browser_mode in {"isolated", "managed-browser"}:
			profile_kwargs["user_data_dir"] = str(artifacts_dir / "browser-profile")

		browser_session = BrowserSession(browser_profile=BrowserProfile(**profile_kwargs))
		await browser_session.start()
		actual_profile = getattr(browser_session, "browser_profile", None)
		actual_user_data_dir = safe_text(getattr(actual_profile, "user_data_dir", "")).strip()
		actual_profile_directory = safe_text(getattr(actual_profile, "profile_directory", "")).strip()
		if cdp_alive and persist_session:
			actual_user_data_dir = safe_text(session_metadata.get("actualUserDataDir")).strip() or str(session_profile_dir)
			actual_profile_directory = safe_text(session_metadata.get("actualProfileDirectory")).strip() or actual_profile_directory
		initial_screenshots: list[dict[str, str]] = []
		start_url = safe_text(task.get("startUrl")).strip()
		if start_url and not task.get("approvalContinuation"):
			await browser_session.navigate_to(start_url)
			await asyncio.sleep(2)
			initial = await capture_browser_screenshot(browser_session, artifacts_dir, "initial.png", "起始页面截图", "initial")
			if initial:
				initial_screenshots.append(initial)
			if initial and is_manual_auth_wait_task(task):
				current_url = ""
				current_title = ""
				try:
					current_url = safe_text(await browser_session.get_current_page_url()).strip()
					current_title = safe_text(await browser_session.get_current_page_title()).strip()
				except Exception:
					pass
				if is_logged_in_page_state(current_url, current_title):
					initial_screenshots.append({"type": "step", "path": initial["path"], "caption": "已登录页面截图"})
				else:
					next_cdp_url = safe_text(getattr(browser_session, "cdp_url", "")).strip()
					pid = browser_process_pid(browser_session)
					session_output = {
						"key": session_key,
						"profileDir": str(session_profile_dir),
						"metadataPath": str(session_metadata_path),
						"cdpUrl": next_cdp_url,
						"pid": pid,
						"keptAlive": keep_alive,
						"keepAliveExpiresAt": keep_alive_expires_at or None,
						"browserMode": browser_mode,
						"executablePath": browser_executable,
						"chromeProfile": chrome_profile or None,
						"actualUserDataDir": actual_user_data_dir or None,
						"actualProfileDirectory": actual_profile_directory or None,
					}
					session_metadata_path.write_text(json.dumps({
						"key": session_key,
						"profileDir": str(session_profile_dir),
						"cdpUrl": next_cdp_url,
						"pid": pid,
						"keptAlive": keep_alive,
						"keepAliveExpiresAt": keep_alive_expires_at or None,
						"browserMode": browser_mode,
						"executablePath": browser_executable,
						"chromeProfile": chrome_profile or None,
						"actualUserDataDir": actual_user_data_dir or None,
						"actualProfileDirectory": actual_profile_directory or None,
						"updatedAt": datetime.now(UTC).isoformat(timespec="seconds").replace("+00:00", "Z"),
					}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
					final = artifacts_dir / "final.png"
					try:
						shutil.copyfile(initial["path"], final)
						initial_screenshots.append({"type": "final", "path": str(final), "caption": "扫码/登录截图"})
					except Exception:
						pass
					# Keep the live browser process attached to the saved CDP URL. QR/OAuth
					# pages often auto-jump after the user scans, and stop() can make the
					# next turn start a fresh process before that transition is observed.
					output_path.write_text(json.dumps({
						"status": "success",
						"summary": "\n".join([
							"已打开登录/授权页面并截取二维码或认证页面。",
							"当前已停留在该页面等待用户扫码或人工认证。",
							"请用户完成扫码后回复“好了”或“扫码完成了继续”，系统将复用当前浏览器会话继续执行原始任务。",
							f"当前 URL：{current_url or '未知'}",
							f"当前标题：{current_title or '未知'}",
						]),
						"steps": ["Step 1: 已打开登录/授权页面并停留等待用户扫码或人工认证。"],
						"screenshots": initial_screenshots,
						"artifactsDir": str(artifacts_dir),
						"session": session_output,
						"diagnostics": {
							"currentUrl": current_url,
							"currentTitle": current_title,
							"earlyManualAuthReturn": True,
						},
					}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
					os._exit(0)
		next_cdp_url = safe_text(getattr(browser_session, "cdp_url", "")).strip()
		pid = browser_process_pid(browser_session) or session_metadata.get("pid")
		session_output = {
			"key": session_key,
			"profileDir": str(session_profile_dir),
			"metadataPath": str(session_metadata_path),
			"cdpUrl": next_cdp_url,
			"pid": pid,
			"keptAlive": keep_alive,
			"keepAliveExpiresAt": keep_alive_expires_at or None,
			"browserMode": browser_mode,
			"executablePath": browser_executable,
			"chromeProfile": chrome_profile or None,
			"actualUserDataDir": actual_user_data_dir or None,
			"actualProfileDirectory": actual_profile_directory or None,
		}
		agent = Agent(
			task=build_task_text(task),
			llm=llm,
			browser_session=browser_session,
			max_failures=6,
		)
		history = await agent.run(max_steps=int(task.get("maxSteps") or 30))
		screenshots = initial_screenshots + copy_last_screenshot(history, artifacts_dir)
		final_result = safe_text(getattr(history, "final_result", lambda: "")())
		history_errors = history_values(history, "errors")
		history_urls = history_values(history, "urls")
		history_actions = history_values(history, "action_names")
		current_url = ""
		current_title = ""
		try:
			current_url = safe_text(await browser_session.get_current_page_url()).strip()
			current_title = safe_text(await browser_session.get_current_page_title()).strip()
		except Exception:
			pass
		final_capture = await capture_browser_screenshot(browser_session, artifacts_dir, "final.png", "最终截图", "final")
		if final_capture:
			screenshots = [item for item in screenshots if item.get("type") != "final"]
			screenshots.append(final_capture)
		if screenshots and not any(item.get("type") == "final" for item in screenshots):
			final = artifacts_dir / "final.png"
			try:
				shutil.copyfile(screenshots[-1]["path"], final)
				screenshots.append({"type": "final", "path": str(final), "caption": "最终截图"})
			except Exception:
				pass
		next_cdp_url = safe_text(getattr(browser_session, "cdp_url", "")).strip()
		pid = browser_process_pid(browser_session)
		session_output = {
			"key": session_key,
			"profileDir": str(session_profile_dir),
			"metadataPath": str(session_metadata_path),
			"cdpUrl": next_cdp_url,
			"pid": pid,
			"keptAlive": keep_alive,
			"keepAliveExpiresAt": keep_alive_expires_at or None,
			"browserMode": browser_mode,
			"executablePath": browser_executable,
			"chromeProfile": chrome_profile or None,
			"actualUserDataDir": actual_user_data_dir or None,
			"actualProfileDirectory": actual_profile_directory or None,
		}
		session_metadata_path.write_text(json.dumps({
			"key": session_key,
			"profileDir": str(session_profile_dir),
			"cdpUrl": next_cdp_url,
			"pid": pid,
			"keptAlive": keep_alive,
			"keepAliveExpiresAt": keep_alive_expires_at or None,
			"browserMode": browser_mode,
			"executablePath": browser_executable,
			"chromeProfile": chrome_profile or None,
			"actualUserDataDir": actual_user_data_dir or None,
			"actualProfileDirectory": actual_profile_directory or None,
			"updatedAt": datetime.now(UTC).isoformat(timespec="seconds").replace("+00:00", "Z"),
		}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
		if not keep_alive:
			await browser_session.kill()
		output = {
			"status": "success" if final_result or screenshots else "failed",
			"summary": final_result or "\n".join([
				"browser-use 没有返回最终文本结果，但浏览器会话已打开并可继续检查。",
				f"当前 URL：{current_url or '未知'}",
				f"当前标题：{current_title or '未知'}",
				"最近错误：" + history_errors[-1] if history_errors else "",
			]).strip(),
			"steps": summarize_steps(history),
			"screenshots": screenshots,
			"artifactsDir": str(artifacts_dir),
			"session": session_output,
			"diagnostics": {
				"currentUrl": current_url,
				"currentTitle": current_title,
				"historyUrls": history_urls,
				"historyActions": history_actions,
				"historyErrors": history_errors,
			},
		}
	except ModuleNotFoundError as exc:
		output = {
			"status": "unavailable",
			"summary": "browser-use Python 依赖尚未安装到内嵌 runtime。",
			"steps": [],
			"screenshots": [],
			"artifactsDir": str(artifacts_dir),
			"session": {
				"key": session_key,
				"profileDir": str(session_profile_dir),
				"metadataPath": str(session_metadata_path),
				"keptAlive": False,
			},
			"error": str(exc),
		}
	except Exception as exc:
		trace_path = artifacts_dir / "runner-error.txt"
		try:
			trace_path.write_text(traceback.format_exc(), encoding="utf-8")
		except Exception:
			pass
		if browser_session is not None:
			try:
				await browser_session.kill()
			except Exception:
				pass
		output = {
			"status": "failed",
			"summary": f"browser-use task failed: {exc}",
			"steps": [],
			"screenshots": [],
			"artifactsDir": str(artifacts_dir),
			"session": {
				"key": session_key,
				"profileDir": str(session_profile_dir),
				"metadataPath": str(session_metadata_path),
				"keptAlive": False,
			},
			"error": str(exc),
			"diagnostics": {
				"tracePath": str(trace_path),
			},
		}

	output_path.write_text(json.dumps(output, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
	return 0


def main() -> int:
	parser = argparse.ArgumentParser()
	parser.add_argument("--input", required=True)
	parser.add_argument("--output", required=True)
	args = parser.parse_args()
	request_path = pathlib.Path(args.input)
	output_path = pathlib.Path(args.output)
	request = json.loads(request_path.read_text(encoding="utf-8"))
	return asyncio.run(run_task(request, output_path))


if __name__ == "__main__":
	sys.exit(main())
