import time

from django.db import close_old_connections, connection
from django.http import StreamingHttpResponse
from django.views import View
from rest_framework.renderers import JSONRenderer

from .views import measurement_data, measurement_queryset, parse_series_ids, problem_response

POLL_SECONDS = 2


class MeasurementStreamView(View):
    """Publiczny strumień SSE z pomiarami zapisanymi po otwarciu połączenia."""

    def get(self, request):
        try:
            series_ids = parse_series_ids(request.GET.get('series'))
        except ValueError:
            response = problem_response(
                400,
                'Niepoprawne żądanie',
                detail='Parametry zapytania są niepoprawne.',
                instance=request.path,
                errors=[{'field': 'series', 'message': 'Identyfikatory serii są niepoprawne.'}],
            )
            response.accepted_renderer = JSONRenderer()
            response.accepted_media_type = 'application/problem+json'
            response.renderer_context = {'request': request}
            return response
        response = StreamingHttpResponse(
            measurement_events(series_ids),
            content_type='text/event-stream',
        )
        response['Cache-Control'] = 'no-cache'
        response['X-Accel-Buffering'] = 'no'
        return response


def measurement_events(series_ids, sleep=time.sleep):
    last_id = measurement_queryset().order_by('-id').values_list('id', flat=True).first() or 0
    try:
        yield ': connected\n\n'
        while True:
            refresh_connection()
            rows = newer_measurements(last_id, series_ids)
            emitted = False
            for item in rows.iterator():
                last_id = item.id
                emitted = True
                yield measurement_event(item)
            if not emitted:
                yield ': ping\n\n'
            sleep(POLL_SECONDS)
    except GeneratorExit:
        return


def refresh_connection():
    if connection.in_atomic_block:
        return
    close_old_connections()


def newer_measurements(after_id, series_ids):
    rows = measurement_queryset().filter(id__gt=after_id).order_by('id')
    if series_ids is not None:
        rows = rows.filter(sensor__series_id__in=series_ids)
    return rows


def measurement_event(measurement):
    payload = JSONRenderer().render(measurement_data(measurement)).decode()
    return f'event: measurement\ndata: {payload}\n\n'
