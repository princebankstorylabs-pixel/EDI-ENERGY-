"""Optional LLM answers with citations. Enabled only when ANTHROPIC_API_KEY is set on the server.
Safety rules: the model sees ONLY numbered village records of the caller's organisation (no usernames, no other organisations); it must cite
records as [R1], [R2]...; an answer with no valid citation is rejected and the rule-based answer is used instead."""
import os
import re

try:
    import httpx
except ImportError:   # only needed when the LLM is actually called
    httpx = None

ANTHROPIC_URL = "https://api.anthropic.com/v1/messages"
GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
SYSTEM = ("You are the EDI Energy analyst. Answer ONLY from the numbered records provided. Cite every factual claim with the record number in "
          "square brackets, like [R3]. If the records do not contain the answer, say so plainly. Never invent statistics, sources, villages "
          "or investment opportunities. The EDI score is experimental and not validated; say so when you rely on it. Be brief (under 150 words). "
          "Reply in the language the question is written in (Hindi or English).")
GENERAL = ("You are the AI assistant inside EDI Energy (Energy Dignity Intelligence, India). You can answer ANY question: energy, formulas, maths, "
           "science, business, coding, writing, general knowledge. Answer clearly and helpfully in the language of the question (Hindi, Hinglish or English). "
           "Keep it short unless the user asks for detail. You have NO access to the user's village records in this mode: never state facts about their "
           "specific villages and never invent statistics, sources or quotes. If you are not sure, say so. For medical, legal or financial questions give "
           "general information and suggest a qualified professional.")


# a space or new line pasted with the key in Render breaks the request, so remove it
for _k in ("GEMINI_API_KEY", "ANTHROPIC_API_KEY"):
    if os.environ.get(_k):
        os.environ[_k] = os.environ[_k].strip().strip('"').strip("'")


class LLMError(Exception):
    pass


def provider():
    p = os.environ.get("EDI_LLM_PROVIDER", "").lower()
    if p in ("gemini", "anthropic"):
        return p if os.environ.get("GEMINI_API_KEY" if p == "gemini" else "ANTHROPIC_API_KEY") else None
    return "gemini" if os.environ.get("GEMINI_API_KEY") else "anthropic" if os.environ.get("ANTHROPIC_API_KEY") else None


def enabled():
    return provider() is not None


_FALLBACK_MODELS = ("gemini-flash-latest", "gemini-2.5-flash", "gemini-2.0-flash", "gemini-flash-lite-latest")
_model_cache = {}   # api key tail -> model name that worked


def _gemini_models():
    """Ask Google which models this key can use for generateContent (best-effort; [] on any problem)."""
    if httpx is None:
        return []
    try:
        r = httpx.get("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", timeout=15,
                      headers={"x-goog-api-key": os.environ["GEMINI_API_KEY"]})
        if r.status_code != 200:
            return []
        names = [m["name"].split("/")[-1] for m in r.json().get("models", []) if "generateContent" in m.get("supportedGenerationMethods", [])]
    except Exception:
        return []
    flash = [n for n in names if "flash" in n and "lite" not in n and not any(x in n for x in ("image", "tts", "live", "preview", "exp", "thinking", "audio"))]
    return sorted(flash, key=lambda n: (n != "gemini-flash-latest", n), reverse=False) + [n for n in names if n not in flash][:3]


def _gemini_call(model, system, user, send):
    gen = {"maxOutputTokens": 1200, "temperature": 0.2}
    if "flash" in model:
        gen["thinkingConfig"] = {"thinkingBudget": 0}
    return send(GEMINI_URL.format(model=model), timeout=30, headers={"x-goog-api-key": os.environ["GEMINI_API_KEY"], "content-type": "application/json"},
                json={"systemInstruction": {"parts": [{"text": system}]}, "contents": [{"role": "user", "parts": [{"text": user}]}], "generationConfig": gen})


def _call(system, user, post=None):
    """One model call -> plain text. Raises LLMError with a short, safe reason (never includes the key)."""
    prov = provider()
    if not prov:
        raise LLMError("LLM is not configured")
    if post is None and httpx is None:
        raise LLMError("The 'httpx' package is not installed")
    send = post or httpx.post
    try:
        if prov == "gemini":
            key = os.environ["GEMINI_API_KEY"][-6:]
            want = os.environ.get("EDI_LLM_MODEL", "")
            model = _model_cache.get(key) or want or "gemini-2.5-flash"
            r = _gemini_call(model, system, user, send)
            if r.status_code == 404:     # model name retired / not available for this key -> find one that works and retry
                tried = {model}
                cands = [m for m in (list(_FALLBACK_MODELS) + (_gemini_models() if post is None else [])) if m not in tried]
                for m in dict.fromkeys(cands):
                    r2 = _gemini_call(m, system, user, send)
                    if r2.status_code == 200:
                        _model_cache[key] = m
                        r = r2
                        break
                    if r2.status_code in (401, 403, 429):
                        r = r2
                        break
        else:
            r = send(ANTHROPIC_URL, timeout=30, headers={"x-api-key": os.environ["ANTHROPIC_API_KEY"], "anthropic-version": "2023-06-01", "content-type": "application/json"},
                     json={"model": os.environ.get("EDI_LLM_MODEL", "claude-sonnet-5-5"), "max_tokens": 600, "system": system, "messages": [{"role": "user", "content": user}]})
        if r.status_code != 200:
            hint = {400: " (check the model name / key)", 401: " (API key rejected)", 403: " (API key not allowed: check it is enabled)",
                    404: " (model not found: remove EDI_LLM_MODEL on the server or set a current model such as gemini-flash-latest)",
                    429: " (quota or rate limit reached)"}.get(r.status_code, "")
            raise LLMError(f"{prov} returned {r.status_code}{hint}")
        j = r.json()
        if prov == "gemini":
            parts = ((j.get("candidates") or [{}])[0].get("content") or {}).get("parts") or []
            text = "".join(p.get("text", "") for p in parts)
        else:
            text = "".join(b.get("text", "") for b in j.get("content", []) if b.get("type") == "text")
    except LLMError:
        raise
    except Exception as ex:
        raise LLMError(f"Could not reach the AI service ({ex.__class__.__name__})")   # class name only, never the key
    text = text.strip()
    if not text:
        raise LLMError("The AI service returned an empty answer (possibly blocked by its safety filter)")
    return text


def _with_history(question, history):
    turns = []
    for h in (history or [])[-6:]:
        t = str(h.get("t", ""))[:800].strip()
        if t:
            turns.append(("User: " if h.get("r") == "u" else "Assistant: ") + t)
    return ("Conversation so far:\n" + "\n".join(turns) + "\n\nNew question: " + question) if turns else question


def general(question, post=None, history=None):
    text = _call(GENERAL, _with_history(question, history), post)
    return {"answer": text, "type": "general AI answer - NOT from your stored data", "source": ["AI model (" + (provider() or "") + ")"], "data_date": "not applicable",
            "confidence": "n/a - general knowledge, verify with official sources", "confidence_score": None,
            "limitations": "General AI answer. It has not looked at your village records and can be wrong; check important facts and numbers."}


def context(rows, limit=40):
    """Lowest-EDI records first (the ones people ask about). Returns (text, records_in_order)."""
    pick = sorted(rows, key=lambda r: (r.get("edi") is None, r.get("edi") if r.get("edi") is not None else 0))[:limit]
    lines = []
    for i, r in enumerate(pick, 1):
        lines.append(f"[R{i}] {r.get('name')} | {r.get('district') or '-'} | {r.get('state')} | pop {r.get('population')} | EDI {r.get('edi')} | "
                     f"access% {r.get('access_pct')} | supply h/day {r.get('supply_hours')} | cost% income {r.get('cost_pct_income')} | "
                     f"clean cooking% {r.get('clean_cooking_pct')} | equity {r.get('equity_pct')} | source {r.get('source')} | date {r.get('data_date') or 'n/a'} | "
                     f"verified {bool(r.get('verified'))}")
    return "\n".join(lines), pick


def check_citations(text, n):
    """-> (valid_refs sorted, invalid_refs sorted)."""
    refs = {int(x) for x in re.findall(r"\[R(\d{1,3})\]", text)}
    return sorted(x for x in refs if 1 <= x <= n), sorted(x for x in refs if not 1 <= x <= n)


def ask(question, rows, post=None, history=None):
    ctx, pick = context(rows)
    if not pick:
        raise LLMError("No records to answer from")
    text = _call(SYSTEM, f"RECORDS:\n{ctx}\n\nQUESTION: {_with_history(question, history)}", post)
    valid, invalid = check_citations(text, len(pick))
    if not valid or invalid:
        raise LLMError("The model answer was not properly cited, so it was discarded")
    cites = [{"ref": f"R{i}", "village": pick[i - 1]["name"], "state": pick[i - 1]["state"], "source": pick[i - 1].get("source"),
              "data_date": pick[i - 1].get("data_date") or "not recorded", "confidence": pick[i - 1].get("confidence")} for i in valid]
    allhigh = all(c["confidence"] == "high" for c in cites)
    return {"answer": text, "type": "AI explanation grounded in stored records (cited)", "source": sorted({c["source"] or "unknown" for c in cites}),
            "data_date": max((c["data_date"] for c in cites), default="not recorded"), "confidence": "high" if allhigh else "low (includes unverified/demo records)",
            "confidence_score": None, "citations": cites,
            "limitations": "AI-written summary of up to 40 stored records (lowest EDI first). Check the cited records. EDI is experimental and unvalidated."}


DATA_WORDS = ("edi", "village", "villages", "gaon", "gram", "गाँव", "गांव", "my data", "our data", "records", "record", "score", "priority", "alert",
              "recommend", "critical", "data gap", "confidence", "verified", "stored", "database", "compare village", "which state", "which district")


def about_records(question, rows):
    """True when the question is about the stored records (mentions EDI/village words or a village / district / state name)."""
    q = question.lower()
    if any(w in q for w in DATA_WORDS):
        return True
    names = {str(r.get(k) or "").strip().lower() for r in rows for k in ("name", "district", "state")}
    return any(len(n) >= 4 and n in q for n in names)
