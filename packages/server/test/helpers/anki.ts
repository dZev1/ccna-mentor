import { zstdCompressSync } from 'node:zlib'
import Database from 'better-sqlite3'
import { zipSync } from 'fflate'

const UNIT = '\x1f'
const NTID = 1712000000001

function zip(entries: Record<string, Uint8Array>): Buffer {
  return Buffer.from(zipSync(entries))
}

function varint(value: number): Buffer {
  const bytes: number[] = []
  let rest = value
  do {
    const byte = rest & 0x7f
    rest = Math.floor(rest / 128)
    bytes.push(rest > 0 ? byte | 0x80 : byte)
  } while (rest > 0)
  return Buffer.from(bytes)
}

function tag(field: number, wireType: number): Buffer {
  return varint(field * 8 + wireType)
}

function lengthDelimited(bytes: Buffer): Buffer {
  return Buffer.concat([varint(bytes.length), bytes])
}

/** Anki stores the field ordinal inside a google.protobuf.UInt32Value. */
function notetypeField(ord: number, name: string): Buffer {
  return Buffer.concat([
    tag(1, 2),
    lengthDelimited(Buffer.concat([tag(1, 0), varint(ord)])),
    tag(2, 2),
    lengthDelimited(Buffer.from(name, 'utf-8')),
  ])
}

function notetypeConfig(fields: { ord: number; name: string }[]): Buffer {
  return Buffer.concat(
    fields.flatMap((field) => [
      tag(8, 2),
      lengthDelimited(notetypeField(field.ord, field.name)),
    ]),
  )
}

function legacyModels(fieldNames: string[]): string {
  return JSON.stringify({
    [NTID]: {
      id: NTID,
      name: 'Basic',
      flds: fieldNames.map((name, ord) => ({ name, ord })),
    },
  })
}

/** Schema 11: models as JSON in `col`, notes keyed by `mid`. */
export function buildSchema11Collection(
  notes: { front: string; back: string; hint?: string }[],
  options: { fieldNames?: string[] } = {},
): Buffer {
  const fieldNames = options.fieldNames ?? ['Front', 'Back', 'Hint']
  const db = new Database(':memory:')
  db.exec('create table col (id integer primary key, models text, decks text)')
  db.exec(
    'create table notes (id integer primary key, guid text, mid integer, flds text, tags text)',
  )
  db.prepare('insert into col (id, models, decks) values (1, ?, ?)').run(
    legacyModels(fieldNames),
    '{}',
  )
  const insert = db.prepare(
    'insert into notes (id, guid, mid, flds, tags) values (?, ?, ?, ?, ?)',
  )
  notes.forEach((note, index) => {
    insert.run(
      index + 1,
      `guid-${index}`,
      NTID,
      [note.front, note.back, note.hint ?? ''].join(UNIT),
      ' network ',
    )
  })
  return Buffer.from(db.serialize())
}

/** Schema 18: notetypes/fields tables, notes keyed by `ntid`. */
export function buildSchema18Collection(
  options: { fieldNames?: string[]; withFieldsTable?: boolean; unicase?: boolean } = {},
): Buffer {
  const fieldNames = options.fieldNames ?? ['Front', 'Back', 'Hint']
  const withFieldsTable = options.withFieldsTable ?? true
  const db = new Database(':memory:')
  db.exec(
    'create table notes (id integer primary key, guid text, ntid integer, flds text, tags text)',
  )
  db.exec(
    'create table notetypes (id integer primary key, name text, mtime_secs integer, usn integer, config blob)',
  )
  if (withFieldsTable) {
    db.exec(
      'create table fields (id integer primary key, ntid integer, ord integer, name text)',
    )
    db.exec(
      'create table templates (id integer primary key, ntid integer, ord integer, name text)',
    )
  }
  if (options.unicase === true) {
    // No driver can declare `COLLATE unicase`; Anki injects it into the schema.
    db.unsafeMode(true)
    db.exec('pragma writable_schema = on')
    db.prepare(
      "update sqlite_master set sql = replace(sql, 'name text', 'name text collate unicase') where name in ('fields', 'notetypes')",
    ).run()
    db.exec('pragma schema_version = 9999')
    db.exec('pragma writable_schema = off')
  }
  db.prepare('insert into notetypes values (?, ?, ?, ?, ?)').run(
    NTID,
    'Redesigned Basic',
    1700000000,
    -1,
    withFieldsTable
      ? Buffer.alloc(0)
      : notetypeConfig(fieldNames.map((name, ord) => ({ ord, name }))),
  )
  if (withFieldsTable) {
    const insertField = db.prepare(
      'insert into fields (id, ntid, ord, name) values (?, ?, ?, ?)',
    )
    fieldNames.forEach((name, ord) => {
      insertField.run(ord + 1, NTID, ord, name)
    })
    db.prepare('insert into templates values (?, ?, ?, ?)').run(1, NTID, 0, 'Card 1')
  }
  const insert = db.prepare(
    'insert into notes (id, guid, ntid, flds, tags) values (?, ?, ?, ?, ?)',
  )
  const rows: { front: string; back: string; hint?: string }[] = [
    { front: '¿Qué es un VLAN?', back: 'Segmenta la capa 2', hint: 'Pista' },
    { front: '¿Qué es STP?', back: 'Evita bucles en la capa 2' },
    { front: '<b>OSI</b>', back: 'Siete capas <img src="x.png">' },
  ]
  rows.forEach((note, index) => {
    insert.run(
      index + 1,
      `guid-${index}`,
      NTID,
      [note.front, note.back, note.hint ?? ''].join(UNIT),
      '',
    )
  })
  return Buffer.from(db.serialize())
}

/** Anki writes this stub next to the real collection for old clients. */
export function buildPlaceholderCollection(): Buffer {
  const db = new Database(':memory:')
  db.exec('create table col (id integer primary key, models text, decks text)')
  db.exec(
    'create table notes (id integer primary key, guid text, mid integer, flds text, tags text)',
  )
  db.prepare('insert into col (id, models, decks) values (1, ?, ?)').run('{}', '{}')
  db.prepare('insert into notes values (?, ?, ?, ?, ?)').run(
    1,
    'placeholder',
    1,
    [
      'This is a placeholder collection',
      'A newer version of Anki is needed to open this file.',
      '',
    ].join(UNIT),
    '',
  )
  return Buffer.from(db.serialize())
}

/** Real `.apkg` as exported by Anki 2.1.50+: zstd framed `collection.anki21b`. */
export function buildModernApkg(
  options: { withFieldsTable?: boolean; fieldNames?: string[]; unicase?: boolean } = {},
): Buffer {
  const collection = buildSchema18Collection(options)
  return zip({
    meta: Buffer.from([0x0a, 0x04, 0x0b, 0x0f, 0x00, 0x10, 0x04]),
    'collection.anki21b': zstdCompressSync(collection),
    'collection.anki2': buildPlaceholderCollection(),
    media: zstdCompressSync(Buffer.alloc(0)),
  })
}

/** Legacy `.apkg`: plain SQLite collections inside the zip. */
export function buildLegacyApkg(
  notes?: { front: string; back: string; hint?: string }[],
): Buffer {
  const collection =
    notes === undefined
      ? buildSchema11Collection([
          { front: '¿Qué es una máscara?', back: 'La parte de red', hint: 'Pista 1' },
          { front: '¿Qué es el gateway?', back: 'La puerta de enlace' },
          { front: '¿Qué es RSS?', back: 'Real Simple Syndication' },
        ])
      : buildSchema11Collection(notes)
  return zip({
    'collection.anki21': collection,
    'collection.anki2': collection,
    media: Buffer.from('{}'),
  })
}

/** Bare collection file, the shape the old importer already accepted. */
export function buildRawSqliteCollection(
  notes?: { front: string; back: string; hint?: string }[],
): Buffer {
  if (notes === undefined) {
    return buildSchema11Collection([{ front: 'Front A', back: 'Back A' }])
  }
  return buildSchema11Collection(notes)
}

export function buildPlaceholderOnlyApkg(): Buffer {
  return zip({ 'collection.anki2': buildPlaceholderCollection() })
}
