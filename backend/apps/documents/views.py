from django.http import FileResponse


def private_file(file, content_type, filename):
    """Stream a stored file to a user the caller has already checked. Files are never exposed by a public URL,
    and browsers and proxies are told not to keep a copy."""
    response = FileResponse(file.open('rb'), content_type=content_type, filename=filename, as_attachment=False)
    response['Cache-Control'] = 'private, no-store'
    return response


def letter_response(letter, name, generated=False):
    """A letter (see models.IssuedLetter): its signed scan once uploaded, otherwise, or when staff ask for it, the
    generated PDF. `name` is the download name without extension, e.g. award-letter-7."""
    if letter.signed_scan and not generated:
        kind, number = name.rsplit('-', 1)
        return private_file(letter.signed_scan, letter.signed_scan_content_type,
                            f'{kind}-signed-{number}{letter.signed_scan.name[-4:]}')
    return private_file(letter.pdf, 'application/pdf', f'{name}.pdf')
