function parts(date, zone) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date)
    .filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
}
export function instantToWall(value, zone) {
  if (!value) return '';
  const p = parts(new Date(value), zone);
  return p.year + '-' + p.month + '-' + p.day + 'T' + p.hour + ':' + p.minute;
}
export function wallToInstant(value, zone) {
  if (!value) return undefined;
  const [y, m, d, h, minute] = value.split(/[-T:]/).map(Number);
  const target = Date.UTC(y, m - 1, d, h, minute);
  let instant = target;
  for (let attempt = 0; attempt < 3; attempt++) {
    const p = parts(new Date(instant), zone);
    const wall = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
    instant += target - wall;
  }
  if (instantToWall(new Date(instant).toISOString(), zone) !== value) throw Error('Waktu lokal tidak tersedia pada zona ini.');
  return new Date(instant).toISOString();
}
