from django.db import models


class DocumentReview(models.TextChoices):
    """Placement Office check of one uploaded file. Empty means not reviewed yet."""
    VERIFIED = 'verified', 'Verified'
    NEEDS_CLARIFICATION = 'needs_clarification', 'Needs clarification'
