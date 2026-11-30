from django.utils import timezone
from rest_framework import serializers

from .choices import DocumentReview
from .validation import inspect_upload


class UploadSerializer(serializers.Serializer):
    """An uploaded file, checked by its real content; the result is kept in `scan_type` for UploadedFile.take()."""
    file = serializers.FileField()

    def validate_file(self, upload):
        self.scan_type = inspect_upload(upload)  # errors show under "file"
        return upload


class SignedLetterSerializer(UploadSerializer):
    """Placement records that the signed letter was issued; the scan of it is optional."""
    signed_issued_on = serializers.DateField()
    file = serializers.FileField(required=False)

    def validate_signed_issued_on(self, value):
        if value > timezone.localdate():
            raise serializers.ValidationError('The date cannot be in the future.')
        if value < self.context['letter'].issued_on:
            raise serializers.ValidationError('The signed letter cannot be issued before the letter was generated.')
        return value


class DocumentReviewSerializer(serializers.Serializer):
    review_status = serializers.ChoiceField(choices=DocumentReview.choices)
    note = serializers.CharField(required=False, allow_blank=True, max_length=500, default='')

    def validate(self, attrs):
        attrs['note'] = attrs['note'].strip()
        if attrs['review_status'] == DocumentReview.NEEDS_CLARIFICATION and not attrs['note']:
            raise serializers.ValidationError({'note': 'Say what is unclear, so the student knows what to fix.'})
        return attrs


def letter_info(letter, url, staff=False):
    """A letter as the screens need it. Staff can also open the generated PDF after the signed scan is uploaded."""
    info = {'reference': letter.reference, 'issued_on': letter.issued_on, 'signed_issued_on': letter.signed_issued_on,
            'signed_copy': bool(letter.signed_scan), 'download_url': url}
    if staff:
        info['generated_url'] = f'{url}?version=generated'
        info['signed_scan_name'] = letter.signed_scan_original_name
    return info
