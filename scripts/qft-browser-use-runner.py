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
	if start_url:
		return f"Open {start_url}. Then complete this task: {goal}"
	return goal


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


async def run_task(request: dict[str, Any], output_path: pathlib.Path) -> int:
	task = request.get("task") if isinstance(request.get("task"), dict) else {}
	provider = request.get("modelProvider") if isinstance(request.get("modelProvider"), dict) else {}
	artifacts_dir = pathlib.Path(request.get("artifactsDir") or output_path.parent)
	session = request.get("session") if isinstance(request.get("session"), dict) else {}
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

		llm = build_llm(provider)
		browser_mode = safe_text(task.get("browserMode")) or "isolated"
		headless = browser_mode != "user-chrome"
		session_metadata = read_json(session_metadata_path)
		cdp_url = safe_text(session_metadata.get("cdpUrl")).strip()
		stale_pid = session_metadata.get("pid")
		cdp_alive = cdp_is_alive(cdp_url)
		if persist_session and not cdp_alive and process_is_alive(stale_pid):
			terminate_stale_browser(stale_pid)
		profile_kwargs: dict[str, Any] = {
			"headless": headless,
			"keep_alive": keep_alive,
			"enable_default_extensions": False,
			"viewport": {"width": 1280, "height": 800},
			"window_size": {"width": 1280, "height": 800},
			"args": [
				"--disable-extensions",
				"--disable-gpu",
				"--no-first-run",
				"--no-default-browser-check",
			],
		}
		chrome_path = pathlib.Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
		if browser_mode == "user-chrome" and chrome_path.exists():
			profile_kwargs["executable_path"] = str(chrome_path)
		if persist_session and cdp_alive:
			profile_kwargs = {
				"cdp_url": cdp_url,
				"keep_alive": keep_alive,
				"viewport": {"width": 1280, "height": 800},
				"window_size": {"width": 1280, "height": 800},
			}
		elif browser_mode == "isolated" and persist_session:
			profile_kwargs["user_data_dir"] = str(session_profile_dir)
		elif browser_mode == "isolated":
			profile_kwargs["user_data_dir"] = str(artifacts_dir / "browser-profile")

		browser_session = BrowserSession(browser_profile=BrowserProfile(**profile_kwargs))
		agent = Agent(
			task=build_task_text(task),
			llm=llm,
			browser_session=browser_session,
			max_failures=6,
		)
		history = await agent.run(max_steps=int(task.get("maxSteps") or 30))
		screenshots = copy_last_screenshot(history, artifacts_dir)
		final_result = safe_text(getattr(history, "final_result", lambda: "")())
		next_cdp_url = safe_text(getattr(browser_session, "cdp_url", "")).strip()
		pid = browser_process_pid(browser_session)
		session_output = {
			"key": session_key,
			"profileDir": str(session_profile_dir),
			"metadataPath": str(session_metadata_path),
			"cdpUrl": next_cdp_url,
			"pid": pid,
			"keptAlive": keep_alive,
		}
		session_metadata_path.write_text(json.dumps({
			"key": session_key,
			"profileDir": str(session_profile_dir),
			"cdpUrl": next_cdp_url,
			"pid": pid,
			"keptAlive": keep_alive,
			"updatedAt": datetime.now(UTC).isoformat(timespec="seconds").replace("+00:00", "Z"),
		}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
		if keep_alive:
			await browser_session.stop()
		else:
			await browser_session.kill()
		output = {
			"status": "success" if final_result else "failed",
			"summary": final_result or "browser-use task finished without a final result.",
			"steps": summarize_steps(history),
			"screenshots": screenshots,
			"artifactsDir": str(artifacts_dir),
			"session": session_output,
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
