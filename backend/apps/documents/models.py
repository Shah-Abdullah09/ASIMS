from django.core.files.base import ContentFile
from django.db import models, transaction
from django.utils import timezone

from .paths import stored_name


class IssuedLetter(models.Model):
    """A letter ASIMS generates as a PDF and the Placement Office signs and stamps by hand. The office records when
    the signed copy was issued and may upload its scan, which the student then gets instead of the PDF.

    Each letter adds the link to its case and the `pdf`, `signed_scan` and `signed_marked_by` fields (their upload
    folder and reverse name differ)."""
    reference = models.CharField(max_length=60, unique=True)
    issued_on = models.DateField()
    generated_at = models.DateTimeField(auto_now_add=True)
    signed_issued_on = models.DateField(null=True, blank=True)
    signed_scan_original_name = models.CharField(max_length=255, blank=True)
    signed_scan_content_type = models.CharField(max_length=50, blank=True)
    signed_scan_size = models.PositiveIntegerField(null=True, blank=True)
    signed_scan_uploaded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        abstract = True

    def __str__(self):
        return self.reference

    def save_pdf(self, content, filename):
        """Store a newly generated PDF; when the letter is regenerated, the old file is deleted."""
        old = (self.pdf.storage, self.pdf.name) if self.pk and self.pdf else None
        self.pdf.save(filename, ContentFile(content), save=False)
        self.save()
        if old:
            old[0].delete(old[1])

    def record_signed_copy(self, issued_on, user, upload=None, scan_type=None):
        """Record when the signed copy was issued and, optionally, its scan (`scan_type` is the (content type,
        extension) found by inspect_upload). A new scan replaces the old one, which is deleted after the commit.
        Returns True the first time the signed copy is recorded."""
        first = self.signed_issued_on is None
        self.signed_issued_on, self.signed_marked_by = issued_on, user
        old = None
        if upload:
            old = (self.signed_scan.storage, self.signed_scan.name) if self.signed_scan else None
            content_type, ext = scan_type
            self.signed_scan_original_name = upload.name[:255]
            upload.name = stored_name(ext)
            self.signed_scan = upload
            self.signed_scan_content_type, self.signed_scan_size = content_type, upload.size
            self.signed_scan_uploaded_at = timezone.now()
        self.save()
        if old:
            transaction.on_commit(lambda: old[0].delete(old[1]))
        return first
