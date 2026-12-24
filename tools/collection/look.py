"""Prints the first rows of the catalog, only the columns that are used, so a look at the log shows whether the table is still the one main.go knows."""
import csv, re, sys

csv.field_size_limit(1 << 30)
used = re.findall(r'"([a-z_]+_[a-z_]+)"', re.search(r'needed = \[\]string\{(.*?)\}', open(__file__.replace('look.py', 'csv.go')).read(), re.S).group(1))
with open(sys.argv[1], newline='', encoding='utf-8', errors='replace') as f:
    for n, row in enumerate(csv.DictReader(f)):
        if n == 0:
            print(len(row), 'columns:', ', '.join(map(str, row)), '\n')
        if n < 4 or 40 < n < 44 or len(row.get('artists_artist_join') or '') > 3 and n < 30:
            print(f'--- row {n + 1}')
            for k in used:
                print(f'  {k} = {(row.get(k) or "")[:260]!r}')
