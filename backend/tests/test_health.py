from __future__ import annotations


def test_health_reports_service_and_runtime_readiness(client):
    response = client.get("/api/health")

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["ffmpeg"] is True
    assert payload["transcriptionRuntime"] in {"coreml", "tensorflow", "tensorflow-lite", "onnx"}
    assert payload["version"] == "0.1.0"
    assert set(payload) == {"status", "ffmpeg", "transcriptionRuntime", "version"}
