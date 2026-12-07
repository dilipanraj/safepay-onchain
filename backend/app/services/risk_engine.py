from decimal import Decimal

from app.schemas.api import RiskLevel, RiskRequest, RiskResponse


def deterministic_risk(request: RiskRequest) -> RiskResponse:
    score = 0
    reasons: list[str] = []
    warnings: list[str] = []
    if request.recipient_first_time:
        score += 25
        reasons.append("This wallet has not been recorded as a previous recipient.")
    if request.amount >= Decimal("500"):
        score += 30
        reasons.append("The amount is large for this demo's safety rules.")
    elif request.amount >= Decimal("100"):
        score += 15
        reasons.append("The amount is above the demo's typical-payment threshold.")
    if not request.address_verified:
        score += 20
        warnings.append("The recipient address has not been independently verified.")
    if request.recipient_name and not request.address_verified:
        score += 10
        warnings.append("A display name is user supplied and does not prove wallet identity.")
    if request.previous_transaction_count == 0 and not request.recipient_first_time:
        score += 15
        reasons.append("No prior transaction metadata was supplied for this recipient.")

    score = min(score, 100)
    if score >= 80:
        level, action = RiskLevel.CRITICAL, "GUARDIAN_APPROVAL"
    elif score >= 55:
        level, action = RiskLevel.HIGH, "ESCROW"
    elif score >= 25:
        level, action = RiskLevel.MEDIUM, "REVIEW"
    else:
        level, action = RiskLevel.LOW, "PROCEED"
    if not reasons:
        reasons.append("No significant risk signals were found in the supplied metadata.")
    return RiskResponse(
        risk_score=score,
        risk_level=level,
        reasons=reasons,
        warnings=warnings,
        requires_escrow=score >= 55,
        requires_guardian=score >= 80,
        recommended_action=action,
    )
from decimal import Decimal

