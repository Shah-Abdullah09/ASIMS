"""Shared by the module dashboards: one headline figure, linking to the queue filtered at a stage."""


def tile(label, count, status=''):
    """One figure; `status` filters the staff queue it links to."""
    return {'label': label, 'count': count, 'status': status}
