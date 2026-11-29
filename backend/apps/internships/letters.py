"""The Internship Recommendation Letter: an A4 PDF on the university letterhead, addressed to the company and
generated when the Placement Office approves the request."""
from django.utils import timezone
from reportlab.lib.units import mm

from apps.documents.pdf import Letter

from .models import RecommendationLetter


def ordinal(number):
    suffix = 'th' if 11 <= number % 100 <= 13 else {1: 'st', 2: 'nd', 3: 'rd'}.get(number % 10, 'th')
    return f'{number}{suffix}'


def render_recommendation_letter(internship, reference, issued_on):
    """The letter as PDF bytes."""
    student, company = internship.student, internship.company
    department = student.department.name if student.department else '-'
    letter = Letter(f'Recommendation letter {reference}')
    letter.letterhead(reference, issued_on)
    letter.space(12 * mm)
    for line in [company.contact_person or 'The HR Manager', company.name, *company.address.splitlines()]:
        letter.paragraph(line.strip())
    letter.space(8 * mm)
    letter.title('INTERNSHIP RECOMMENDATION LETTER')
    letter.space(12 * mm)
    letter.details([('Name', student.full_name),
                    ('Registration ID', student.registration_id or '-'),
                    ('Program', internship.program.name),
                    ('Department', department),
                    ('Internship ID', internship.reference)])
    letter.space(6 * mm)
    letter.paragraph('Dear Sir or Madam,')
    letter.space(4)
    letter.paragraph(
        f'This is to certify that {student.full_name} is a student of the {ordinal(internship.semester)} semester of '
        f'{internship.program.name}, Department of {department}, Air University Multan. An internship is part of the '
        'requirements of the degree program.')
    letter.space(6)
    letter.paragraph(
        f'We recommend the student for an internship at {company.name} of {internship.duration_weeks} weeks '
        f'({internship.get_mode_display().lower()}), starting on {internship.start_date:%d %B %Y}. We would be '
        'grateful if you could offer the student this opportunity.')
    letter.space(6)
    letter.paragraph(
        'The university will assign a Faculty Supervisor, who may contact you about the student\'s progress. At the '
        'end of the internship we will ask you to complete the Internship Evaluation Form and to issue an internship '
        'completion certificate.')
    letter.space(6)
    letter.paragraph('Thank you for your support.')
    letter.space(26 * mm)
    letter.signature()
    return letter.finish('Valid when signed and stamped by the Placement Office.')


def issue_recommendation_letter(internship):
    """Create (or recreate, after a correction) the request's recommendation letter."""
    issued_on = timezone.localdate()
    reference = RecommendationLetter.reference_for(internship)
    letter = RecommendationLetter.objects.filter(internship=internship).first() or RecommendationLetter(
        internship=internship)
    letter.reference, letter.issued_on = reference, issued_on
    letter.save_pdf(render_recommendation_letter(internship, reference, issued_on), 'recommendation-letter.pdf')
    return letter
