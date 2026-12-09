"""Prepare a review workbook from Aercom's DATOS and Cliente sheets."""

import argparse
import json
from collections import Counter, defaultdict
from datetime import date, datetime, time
from hashlib import file_digest
from os import link
from pathlib import Path
from tempfile import TemporaryDirectory

from openpyxl import Workbook, load_workbook
from openpyxl.cell import WriteOnlyCell
from openpyxl.utils import column_index_from_string, get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation


WORK_HEADERS = {
    'ER': 'Trabajo N°', 'ES': 'ESTADO', 'ET': 'Técnico', 'EU': 'Fecha', 'EV': 'Turno',
    'EW': 'H. Inicio', 'EX': 'H. Fin', 'EZ': 'Cód. Cliente', 'FD': 'Servicio',
    'FE': 'Completado Fecha', 'FF': 'Reprog. N°', 'FG': 'Tipo de Cliente',
    'FH': 'Reprogramado Motivo', 'FI': 'Cancelado Fecha', 'FJ': 'Unidad de Negocio',
    'FK': 'Retrabajo Motivo', 'FL': 'N.S. N°', 'FM': 'P.S. N°', 'FN': 'Vehículo',
    'FO': 'Equipamiento / Herramientas Necesarias', 'FP': 'Observaciones',
    'FQ': 'Ingreso', 'FR': 'Egreso',
}
CLIENT_HEADERS = {
    'I': 'Código', 'J': 'Razón Social', 'K': 'Locación', 'L': 'Tipo de Equipo',
    'M': 'Cód. Cliente Nativo', 'N': 'P.S / Contrat', 'O': 'Vto Contrato',
}
VISIT_SERVICES = {
    'control periódico': 'Control periódico',
    'control de ingreso': 'Control de ingreso',
    'm. preventivo': 'Mantenimiento preventivo',
    'm. correctivo': 'Mantenimiento correctivo',
    'mantenimiento preventivo': 'Mantenimiento preventivo',
    'mantenimiento correctivo': 'Mantenimiento correctivo',
}
CLIENT_DETAILS = ('Razón social catálogo', 'Locación catálogo', 'Equipo catálogo', 'Código nativo')


def normalize(value):
    return ' '.join(str(value).split()).casefold() if value is not None else ''


def has_value(value):
    return normalize(value) not in ('', '0', '0.0', '-', '—')


def records(workbook, sheet, header_row, headers, last_row=None):
    if sheet not in workbook.sheetnames:
        raise ValueError(f'Falta la hoja {sheet}.')
    first = column_index_from_string(next(iter(headers)))
    last = column_index_from_string(next(reversed(headers)))
    columns = [get_column_letter(index) for index in range(first, last + 1)]
    rows = workbook[sheet].iter_rows(
        min_row=header_row, max_row=last_row, min_col=first, max_col=last, values_only=True,
    )
    actual = dict(zip(columns, next(rows, ())))
    for column, label in headers.items():
        if normalize(actual.get(column)) != normalize(label):
            raise ValueError(f'Se esperaba «{label}» en {sheet}!{column}{header_row}.')
    return ((number, dict(zip(columns, row))) for number, row in enumerate(rows, header_row + 1))


def clock(value):
    if isinstance(value, time):
        return value
    if isinstance(value, (int, float)) and 0 <= value < 24 and int(value) == value:
        return time(int(value))
    if isinstance(value, str):
        try:
            hour = time.fromisoformat(value.strip())
            if hour.tzinfo is None:
                return hour
        except ValueError:
            pass
    return None


def append(sheet, values):
    cells = []
    for value in values:
        if isinstance(value, str):
            cell = WriteOnlyCell(sheet, value=value)
            cell.data_type = 's'
            cells.append(cell)
        else:
            cells.append(value)
    sheet.append(cells)


def tab(workbook, name, headings, widths):
    sheet = workbook.create_sheet(name)
    sheet.freeze_panes = 'C2'
    for col, width in enumerate(widths, 1):
        sheet.column_dimensions[get_column_letter(col)].width = width
    append(sheet, headings)
    return sheet


def prepare(source, destination):
    with source.open('rb') as stream:
        digest = file_digest(stream, 'sha256').hexdigest()
        stream.seek(0)
        book = load_workbook(stream, read_only=True, data_only=True, keep_links=False)
        try:
            return write_review(book, source.name, digest, destination)
        finally:
            book.close()


def write_review(book, filename, digest, destination):
    catalog = defaultdict(list)
    for number, row in records(book, 'Cliente', 8, CLIENT_HEADERS):
        if has_value(row['I']) and has_value(row['J']):
            catalog[normalize(row['I'])].append((number, row))

    work = records(book, 'DATOS', 21, WORK_HEADERS, last_row=5000)
    review = Workbook(write_only=True)
    summary = tab(review, 'Resumen', ['Control', 'Resultado'], [45, 80])
    planned_fields = ('ER', 'EU', 'ET', 'FD', 'ES')
    extra_fields = [key for key in WORK_HEADERS if key not in planned_fields]
    headings = [
        'Fila DATOS', 'Trabajo N°', 'Fecha prevista', 'Técnico', 'Servicio', 'Estado en Excel',
        'Estado confirmado', 'Fecha de realización confirmada', 'Motivos de revisión',
        'Filas Cliente', 'Fila Cliente confirmada', *CLIENT_DETAILS,
        *(WORK_HEADERS[key] for key in extra_fields),
    ]
    jobs = tab(review, 'Trabajos', headings, [12, 14, 18, 25, 30, 20, 21, 24, 70, 18, 25, 32, 28, 18, 18])
    matches = tab(review, 'Códigos ambiguos',
                  ['Fila Cliente', *CLIENT_HEADERS.values()],
                  [14, 16, 38, 30, 18, 20, 18, 18])
    counts = Counter()
    issues = Counter()
    ambiguous = set()
    source_fields = set(WORK_HEADERS) - {'ER', 'ES', 'EV'}
    details = ('J', 'K', 'L', 'M')
    compare_fields = ('J', 'K', 'L', 'M', 'N', 'O')

    for number, row in work:
        if not any(has_value(row[key]) for key in source_fields):
            continue
        counts['Filas a revisar'] += 1
        reasons = []
        if isinstance(row['EU'], date):
            counts['Con fecha prevista'] += 1
        else:
            reasons.append('Fecha prevista ausente o inválida')
        if not has_value(row['ET']):
            reasons.append('Falta técnico')
        if not has_value(row['FD']):
            reasons.append('Falta servicio')
        elif normalize(row['FD']) not in VISIT_SERVICES:
            reasons.append('Clasificar la actividad para el piloto')
        if has_value(row['EW']) or has_value(row['EX']):
            start, end = clock(row['EW']), clock(row['EX'])
            if start is None or end is None or end <= start:
                reasons.append('Revisar horario')

        code = normalize(row['EZ'])
        candidates = catalog.get(code, [])
        distinct = {tuple(normalize(item[key]) for key in compare_fields) for _, item in candidates}
        client = None
        if not has_value(row['EZ']):
            reasons.append('Falta código de cliente')
        elif not candidates:
            reasons.append('Código sin ficha en Cliente')
        elif len(distinct) > 1:
            ambiguous.add(code)
            reasons.append('Código con fichas distintas')
        else:
            counts['Con ficha de cliente identificada'] += 1
            client = candidates[0][1]
        issues.update(reasons)
        append(jobs, [
            number, row['ER'], row['EU'], row['ET'], row['FD'], row['ES'],
            None, None, '; '.join(reasons), ', '.join(str(i) for i, _ in candidates), None,
            *(client[key] if client else None for key in details),
            *(row[key] for key in extra_fields),
        ])

    for code in sorted(ambiguous):
        for number, row in catalog[code]:
            append(matches, [number, *row.values()])
    for label, value in [
        ('Archivo de origen', filename), ('SHA-256 de origen', digest),
        ('Estados confirmados', 'Completar con Servicios; cada fila empieza sin confirmar.'),
        ('Rango de origen', 'DATOS, filas 22 a 5000, con algún dato operativo.'),
        ('Códigos ambiguos utilizados', len(ambiguous)), *counts.items(), *issues.items(),
    ]:
        append(summary, [label, value])
    if counts['Filas a revisar']:
        last_row = counts['Filas a revisar'] + 1
        jobs.auto_filter.ref = f'A1:{get_column_letter(len(headings))}{last_row}'
        status = DataValidation(type='list', formula1='"Pendiente,Realizado,Cancelado"', allow_blank=True)
        status.showErrorMessage = True
        status.add(f'G2:G{last_row}')
        jobs.data_validations.append(status)
    with TemporaryDirectory(dir=destination.parent) as directory:
        temporary = Path(directory) / 'revision.xlsx'
        review.save(temporary)
        link(temporary, destination)
    return counts, issues


def review_rows(workbook, sheet, columns):
    if sheet not in workbook.sheetnames:
        raise ValueError(f'Falta la hoja {sheet}.')
    rows = workbook[sheet].values
    headers = next(rows, ())
    for column in columns:
        if headers.count(column) != 1:
            raise ValueError(f'La hoja {sheet} debe tener una columna «{column}».')
    return (dict(zip(headers, values)) for values in rows)


def clean(value):
    return str(value).strip() if has_value(value) else ''


def reviewed_client(row, catalog):
    code = normalize(row['Cód. Cliente'])
    selection = clean(row['Fila Cliente confirmada'])
    candidates = {part.strip() for part in clean(row['Filas Cliente']).split(',') if part.strip()}
    if selection and selection not in candidates:
        raise ValueError('La fila de cliente confirmada no coincide con las fichas propuestas.')
    if code in catalog:
        client = catalog[code].get(selection)
        if client is None:
            raise ValueError('Elegí la ficha correcta en «Fila Cliente confirmada».')
        return client['Razón Social'], client['Locación'], client['Tipo de Equipo'], client['Cód. Cliente Nativo']
    return tuple(row[key] for key in CLIENT_DETAILS)


def pending_visit(row, catalog):
    name, location, equipment, native_code = reviewed_client(row, catalog)
    kind = normalize(row['Tipo de Cliente'])
    service = VISIT_SERVICES.get(normalize(row['Servicio']))
    if kind not in ('abonado', 'tercero'):
        raise ValueError('El ensayo admite visitas de Abonado o Tercero con tipo confirmado.')
    if not all(has_value(value) for value in (name, row['Cód. Cliente'], row['Trabajo N°'], row['Técnico'])):
        raise ValueError('Verificá el trabajo, el cliente y el técnico.')
    if not service:
        raise ValueError('El tipo de actividad requiere una definición antes de cargarlo como visita.')
    day = row['Fecha prevista']
    if isinstance(day, datetime):
        day = day.date()
    if not isinstance(day, date):
        try:
            day = date.fromisoformat(clean(day))
        except ValueError:
            raise ValueError('Indicá la fecha prevista como fecha de Excel o AAAA-MM-DD.') from None
    start, end = row['H. Inicio'], row['H. Fin']
    if start not in (None, '') or end not in (None, ''):
        start, end = clock(start), clock(end)
        if start is None or end is None or end <= start or start.second or end.second or start.microsecond or end.microsecond:
            raise ValueError('Revisá las horas de inicio y fin de la visita.')
    return {
        'row': row['Fila DATOS'], 'work': clean(row['Trabajo N°']),
        'client': clean(name), 'kind': kind.capitalize(), 'client_code': clean(row['Cód. Cliente']),
        'native_code': clean(native_code), 'equipment': clean(equipment), 'location': clean(location),
        'technician': clean(row['Técnico']), 'service': service, 'date': day.isoformat(),
        'start': start.strftime('%H:%M') if start else '', 'end': end.strftime('%H:%M') if end else '',
        'shift': clean(row['Turno']), 'service_ref': clean(row['N.S. N°']), 'order_ref': clean(row['P.S. N°']),
        'note': clean(row['Observaciones']),
    }


def confirmed_review(source):
    workbook = load_workbook(source, read_only=True, data_only=True, keep_links=False)
    try:
        catalog = defaultdict(dict)
        for item in review_rows(workbook, 'Códigos ambiguos', ['Fila Cliente', *CLIENT_HEADERS.values()]):
            if has_value(item['Código']):
                catalog[normalize(item['Código'])][clean(item['Fila Cliente'])] = item
        columns = [
            'Fila DATOS', 'Trabajo N°', 'Fecha prevista', 'Técnico', 'Servicio', 'Estado confirmado',
            'Filas Cliente', 'Fila Cliente confirmada', *CLIENT_DETAILS,
            'Tipo de Cliente', 'Cód. Cliente', 'H. Inicio', 'H. Fin', 'Turno',
            'N.S. N°', 'P.S. N°', 'Observaciones',
        ]
        visits, errors = [], []
        counts = Counter()
        seen_rows = set()
        seen_works = set()
        for row in review_rows(workbook, 'Trabajos', columns):
            state = normalize(row['Estado confirmado'])
            if not state:
                if row['Fila DATOS'] is not None:
                    counts['sin_confirmar'] += 1
                continue
            line = row['Fila DATOS']
            work = normalize(row['Trabajo N°'])
            try:
                if type(line) is not int or not 22 <= line <= 5000 or line in seen_rows:
                    raise ValueError('La fila de origen falta, está fuera del rango o está repetida.')
                seen_rows.add(line)
                if state in ('realizado', 'cancelado'):
                    counts[state] += 1
                    continue
                if state != 'pendiente':
                    raise ValueError('Estado confirmado no reconocido.')
                if work in seen_works:
                    raise ValueError('El número de trabajo está repetido en los pendientes.')
                seen_works.add(work)
                visits.append(pending_visit(row, catalog))
            except ValueError as error:
                errors.append(f'Fila DATOS {line if isinstance(line, int) else "sin número"}: {error}')
        return {'visits': visits, 'errors': errors, 'counts': counts}
    finally:
        workbook.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path, help='Agenda de origen (.xlsm o .xlsx)')
    parser.add_argument('destination', type=Path, nargs='?', help='Archivo de revisión nuevo (.xlsx)')
    parser.add_argument('--confirmados', action='store_true', help='Leer una revisión y devolver los trabajos para ensayar')
    args = parser.parse_args()
    if args.confirmados:
        if args.destination is not None:
            parser.error('Para leer confirmaciones indicá solo la planilla de revisión.')
        try:
            print(json.dumps(confirmed_review(args.source)))
        except (OSError, ValueError) as error:
            parser.exit(1, f'{error}\n')
        return
    if not args.destination:
        parser.error('Indicá el archivo de revisión de salida.')
    if args.destination.suffix.lower() != '.xlsx':
        parser.error('La salida debe ser un archivo .xlsx.')
    if args.destination.exists():
        parser.error(f'La salida ya existe: {args.destination}')
    try:
        counts, issues = prepare(args.source, args.destination)
    except (OSError, ValueError) as error:
        parser.exit(1, f'{error}\n')
    print(f'{counts["Filas a revisar"]} filas de la hoja DATOS. '
          f'{counts["Con fecha prevista"]} con fecha, '
          f'{issues["Código con fichas distintas"]} con código ambiguo.')
    print(args.destination)


if __name__ == '__main__':
    main()
