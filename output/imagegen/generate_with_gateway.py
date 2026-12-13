#!/usr/bin/env python3
"""Generate a local image through the XXCY image-batch API."""

import argparse
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path


DEFAULT_BASE_URL = "https://ai.xxcy.shop"
PROMPT_PATH = Path(__file__).with_name("ui-prompt.txt")
OUTPUT_PATH = Path(__file__).with_name("relationship-mini-program-4-screens.png")


def request_json(api_key, path, method="GET", payload=None, idempotency_key=None):
    headers = {"Authorization": f"Bearer {api_key}"}
    body = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    if idempotency_key:
        headers["Idempotency-Key"] = idempotency_key

    request = urllib.request.Request(
        f"{os.environ.get('XXCY_API_BASE_URL', DEFAULT_BASE_URL).rstrip('/')}{path}",
        data=body,
        headers=headers,
        method=method,
    )
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"API request failed ({error.code}): {detail}") from error


def list_models(api_key):
    response = request_json(api_key, "/v1/images/batches/models")
    print(json.dumps(response, ensure_ascii=False, indent=2))


def generate(api_key, model, output_path):
    prompt = PROMPT_PATH.read_text(encoding="utf-8").strip()
    request = {
        "model": model,
        "task_name": "亲密关系小程序四屏视觉稿",
        "image_size": "1K",
        "response_mime_type": "image/png",
        "items": [{"custom_id": "relationship-ui-4-screens", "prompt": prompt}],
    }
    batch = request_json(
        api_key,
        "/v1/images/batches",
        method="POST",
        payload=request,
        idempotency_key=f"relationship-ui-{int(time.time())}",
    )
    batch_id = batch["id"]
    print(f"已提交生图任务：{batch_id}")

    while True:
        batch = request_json(api_key, f"/v1/images/batches/{urllib.parse.quote(batch_id)}")
        status = batch.get("status", "unknown")
        print(f"任务状态：{status}")
        if status == "completed":
            break
        if status in {"failed", "cancelled", "output_deleted"}:
            raise RuntimeError(f"生图任务未成功完成：{json.dumps(batch, ensure_ascii=False)}")
        time.sleep(8)

    items_response = request_json(api_key, f"/v1/images/batches/{urllib.parse.quote(batch_id)}/items")
    items = items_response.get("data", [])
    if not items:
        raise RuntimeError("任务已完成，但平台没有返回可下载的图片条目。")

    image_item = items[0]
    item_id = image_item["id"]
    content_path = (
        f"/v1/images/batches/{urllib.parse.quote(batch_id)}/items/"
        f"{urllib.parse.quote(item_id)}/content?image_index=0"
    )
    request = urllib.request.Request(
        f"{os.environ.get('XXCY_API_BASE_URL', DEFAULT_BASE_URL).rstrip('/')}{content_path}",
        headers={"Authorization": f"Bearer {api_key}"},
    )
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            image_bytes = response.read()
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"图片下载失败 ({error.code}): {detail}") from error

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_bytes(image_bytes)
    print(f"图片已保存到：{output_path}")


def main():
    parser = argparse.ArgumentParser(description="通过 XXCY 图片 API 生成四屏小程序视觉稿")
    parser.add_argument("--list-models", action="store_true", help="读取账户当前可用的图片模型")
    parser.add_argument("--model", help="使用平台返回的模型名称")
    parser.add_argument("--output", type=Path, default=OUTPUT_PATH, help="输出图片路径")
    args = parser.parse_args()

    api_key = os.environ.get("XXCY_API_KEY")
    if not api_key and sys.platform == "darwin":
        result = subprocess.run(
            ["security", "find-generic-password", "-a", os.environ.get("USER", ""), "-s", "xxcy-image-api", "-w"],
            capture_output=True,
            text=True,
            check=False,
        )
        if result.returncode == 0:
            api_key = result.stdout.strip()
    if not api_key:
        parser.error("未找到平台 API Key。请先将 Key 存入 macOS 钥匙串，或设置 XXCY_API_KEY 环境变量。")
    if args.list_models:
        list_models(api_key)
        return
    if not args.model:
        parser.error("生图前请先运行 --list-models 查看模型，再通过 --model 指定模型。")
    generate(api_key, args.model, args.output)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"错误：{error}", file=sys.stderr)
        sys.exit(1)
