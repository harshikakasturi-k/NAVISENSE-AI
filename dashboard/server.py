#!/usr/bin/env python3
"""Serve the NAVISENSE prototype and bridge optional local Ollama inference."""
from __future__ import annotations

import argparse
import json
import os
import re
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent
OLLAMA_URL = os.environ.get("NAVISENSE_OLLAMA_URL", "http://127.0.0.1:11434")
MODEL_ID = os.environ.get("NAVISENSE_MODEL_ID", "qwen3.5:4b")
FIELDS = [
    "observed_condition", "possible_fault", "severity", "supporting_evidence",
    "missing_information", "verification_steps", "recommended_action",
]
LIST_FIELDS = {"supporting_evidence", "missing_information", "verification_steps"}
SCHEMA = {
    "type": "object",
    "properties": {
        "observed_condition": {"type": "string"},
        "possible_fault": {"type": "string"},
        "severity": {"type": "string"},
        "supporting_evidence": {"type": "array", "items": {"type": "string"}},
        "missing_information": {"type": "array", "items": {"type": "string"}},
        "verification_steps": {"type": "array", "items": {"type": "string"}},
        "recommended_action": {"type": "string"},
    },
    "required": FIELDS,
    "additionalProperties": False,
}
PROMPT = """You are NAVISENSE, an assistant for cautious machinery condition assessment.
Use only the supplied synthetic sensor context and question. The values are illustrative and are not validated operating limits. Do not invent readings, specifications, thresholds, or events. Separate observations from hypotheses, state uncertainty and missing information, and suggest verification/escalation without prescribing unsupported interventions. If severity cannot be assigned from validated criteria supplied in the context, return undetermined.
Return exactly one JSON object matching the requested schema.

Question:
{question}

Sensor context (JSON):
{sensor_context}"""


def request_ollama(path: str, body: dict | None = None, timeout: float = 2.0) -> dict:
    data = None if body is None else json.dumps(body).encode("utf-8")
    headers = {} if data is None else {"Content-Type": "application/json"}
    request = Request(f"{OLLAMA_URL}{path}", data=data, headers=headers)
    with urlopen(request, timeout=timeout) as response:
        return json.loads(response.read())


def model_status() -> dict:
    try:
        tags = request_ollama("/api/tags", timeout=1.5)
        available = [item.get("name", "") for item in tags.get("models", [])]
        matching = any(name == MODEL_ID or name.split(":", 1)[0] == MODEL_ID.split(":", 1)[0] for name in available)
        return {"ollama_available": True, "model_available": matching, "model_id": MODEL_ID,
                "available_models": available}
    except (URLError, TimeoutError, OSError, ValueError) as error:
        return {"ollama_available": False, "model_available": False, "model_id": MODEL_ID,
                "available_models": [], "message": str(error)}


def parse_model_json(raw: str) -> dict:
    text = raw.strip()
    try:
        result = json.loads(text)
    except json.JSONDecodeError:
        start = text.find("{")
        if start < 0:
            raise ValueError("Model did not return a JSON object")
        result, _ = json.JSONDecoder().raw_decode(text[start:])
    if not isinstance(result, dict):
        raise ValueError("Model response was not a JSON object")
    parsed = {}
    for field in FIELDS:
        value = result.get(field, [] if field in LIST_FIELDS else "undetermined")
        if field in LIST_FIELDS:
            if not isinstance(value, list):
                value = [str(value)] if value else []
            parsed[field] = [str(item) for item in value]
        else:
            parsed[field] = str(value)
    return parsed


class Handler(SimpleHTTPRequestHandler):
    server_version = "NAVISENSEPrototype/1.0"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def send_json(self, code: int, payload: dict) -> None:
        content = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self):
        if urlparse(self.path).path == "/api/status":
            return self.send_json(200, model_status())
        return super().do_GET()

    def do_POST(self):
        if urlparse(self.path).path != "/api/assess":
            return self.send_json(404, {"error": "Unknown API route"})
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > 64_000:
                return self.send_json(400, {"error": "Request body must be between 1 and 64000 bytes"})
            payload = json.loads(self.rfile.read(length))
            question = str(payload.get("question", "")).strip()
            sensor_context = payload.get("sensor_context")
            if not question or len(question) > 1000 or not isinstance(sensor_context, dict):
                return self.send_json(400, {"error": "Provide a question (up to 1000 characters) and a sensor_context object"})
            status = model_status()
            if not status["model_available"]:
                return self.send_json(503, {"error": f"Local model unavailable. Start Ollama and make {MODEL_ID} available.", "status": status})
            prompt = PROMPT.format(question=question, sensor_context=json.dumps(sensor_context, ensure_ascii=False))
            response = request_ollama("/api/chat", {
                "model": MODEL_ID,
                "messages": [{"role": "user", "content": prompt}],
                "stream": False,
                "think": False,
                "format": SCHEMA,
                "options": {"temperature": 0, "num_predict": 500},
            }, timeout=900)
            raw = response.get("message", {}).get("content", "")
            return self.send_json(200, {**parse_model_json(raw), "model_id": MODEL_ID,
                                        "backend": "Ollama live inference", "source": "LIVE"})
        except HTTPError as error:
            detail = error.read().decode("utf-8", errors="replace")
            return self.send_json(502, {"error": f"Ollama returned HTTP {error.code}", "detail": detail[:1000]})
        except (URLError, TimeoutError, OSError) as error:
            return self.send_json(503, {"error": f"Could not reach Ollama at {OLLAMA_URL}: {error}"})
        except (json.JSONDecodeError, ValueError, TypeError) as error:
            return self.send_json(400, {"error": str(error)})

    def log_message(self, format, *args):
        print("%s - %s" % (self.address_string(), format % args))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="127.0.0.1", help="Bind locally by default")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    server = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"NAVISENSE dashboard: http://{args.host}:{args.port}")
    print(f"Ollama model target: {MODEL_ID} at {OLLAMA_URL}")
    server.serve_forever()


if __name__ == "__main__":
    main()
