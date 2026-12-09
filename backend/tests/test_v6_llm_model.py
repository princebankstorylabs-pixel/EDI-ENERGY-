"""v6: a retired / unknown Gemini model name (HTTP 404) must not break the AI.  python -m pytest backend/tests/test_v6_llm_model.py -q"""
import pytest
from backend.app import llm


class R:
    def __init__(self, code, j=None):
        self.status_code, self._j = code, j or {}

    def json(self):
        return self._j


OK = {"candidates": [{"content": {"parts": [{"text": "100"}]}}]}


@pytest.fixture(autouse=True)
def env(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key-123456")
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("EDI_LLM_PROVIDER", raising=False)
    llm._model_cache.clear()


def test_404_falls_back_to_a_working_model_and_remembers_it(monkeypatch):
    monkeypatch.setenv("EDI_LLM_MODEL", "gemini-retired-model")
    seen = []

    def post(url, **kw):
        seen.append(url.split("/models/")[1].split(":")[0])
        return R(200, OK) if "gemini-flash-latest" in url else R(404)

    assert llm._call("s", "74+26", post) == "100"
    assert seen[0] == "gemini-retired-model" and seen[-1] == "gemini-flash-latest"
    seen.clear()
    assert llm._call("s", "again", post) == "100" and seen == ["gemini-flash-latest"]   # cached, no new search


def test_404_everywhere_gives_a_helpful_message():
    with pytest.raises(llm.LLMError) as e:
        llm._call("s", "x", lambda url, **kw: R(404))
    assert "404" in str(e.value) and "EDI_LLM_MODEL" in str(e.value)


def test_other_errors_are_not_retried_and_never_leak_the_key():
    calls = []

    def post(url, **kw):
        calls.append(url)
        return R(403)

    with pytest.raises(llm.LLMError) as e:
        llm._call("s", "x", post)
    assert len(calls) == 1 and "test-key" not in str(e.value) and "403" in str(e.value)
