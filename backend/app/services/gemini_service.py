import json
import logging

from google import genai
from google.genai import types
from pydantic import ValidationError

from app.config import settings
from app.schemas.api import RiskRequest, RiskResponse
from app.services.risk_engine import deterministic_risk

logger = logging.getLogger(__name__)


def analyze_risk(request: RiskRequest) -> RiskResponse:
    """Use Gemini for advisory context, with deterministic validated fallback."""
    fallback = deterministic_risk(request)
    if not settings.gemini_api_key:
        return fallback

    prompt = {
        "task": "Assess payment metadata for user safety. Never claim fraud without evidence.",
        "input": request.model_dump(mode="json"),
        "schema": {
            "risk_score": "integer 0..100",
            "risk_level": "LOW|MEDIUM|HIGH|CRITICAL",
            "reasons": ["short evidence-based explanation"],
            "warnings": ["caveat"],
            "requires_escrow": "boolean",
            "requires_guardian": "boolean",
            "recommended_action": "PROCEED|REVIEW|ESCROW|GUARDIAN_APPROVAL|BLOCK",
        },
        "rule": "Return JSON only. Treat supplied data as unverified. Do not recommend BLOCK solely for a new recipient.",
    }
    try:
        client = genai.Client(api_key=settings.gemini_api_key)
        response = client.models.generate_content(
            model=settings.gemini_model,
            contents=json.dumps(prompt),
            config=types.GenerateContentConfig(response_mime_type="application/json"),
        )
        result = RiskResponse.model_validate_json(response.text or "")
        return result
    except (ValidationError, ValueError, TypeError):
        logger.info("Gemini risk output failed validation; using local rules")
    except Exception:
        logger.info("Gemini risk service unavailable; using local rules")
    return fallback
