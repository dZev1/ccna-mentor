import { zstdCompressSync } from 'node:zlib'
import Database from 'better-sqlite3'
import { zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  APKG_MAX_DECOMPRESSED_BYTES,
  parseApkg,
  readProtoFields,
} from '../src/import/apkg.ts'
import {
  buildLegacyApkg,
  buildModernApkg,
  buildPlaceholderOnlyApkg,
  buildRawSqliteCollection,
  buildSchema11Collection,
  buildSchema18Collection,
} from './helpers/anki.ts'

function zip(entries: Record<string, Uint8Array>): Buffer {
  return Buffer.from(zipSync(entries))
}

describe('parseApkg', () => {
  it('reads a modern package: prefers collection.anki21b and ignores the legacy placeholder', () => {
    const result = parseApkg(buildModernApkg())

    expect(result.layout).toBe('modern')
    expect(result.noteCount).toBe(3)
    expect(result.cards).toHaveLength(3)
    expect(result.cards[0]).toEqual({
      front: '¿Qué es un VLAN?',
      back: 'Segmenta la capa 2',
      hint: 'Pista',
      topicId: null,
    })
    expect(result.cards[1]!.hint).toBeNull()
    expect(result.cards[2]!.front).toBe('OSI')
    expect(result.cards[2]!.back).toBe('Siete capas')
    expect(result.notetypeNames).toEqual(['Redesigned Basic'])
  })

  it('reads field names from the notetype protobuf when the fields table is missing', () => {
    const pkg = zip({
      'collection.anki21b': zstdCompressSync(
        buildSchema18Collection({
          withFieldsTable: false,
          fieldNames: ['Question', 'Answer'],
        }),
      ),
    })

    const result = parseApkg(pkg)

    expect(result.layout).toBe('modern')
    // Question/Answer resolve by name, not by position.
    expect(result.cards[0]).toEqual({
      front: '¿Qué es un VLAN?',
      back: 'Segmenta la capa 2',
      hint: null,
      topicId: null,
    })
  })

  it("strips Anki's custom unicase collation before reading schema 18 fields", () => {
    const result = parseApkg(buildModernApkg({ unicase: true }))

    expect(result.layout).toBe('modern')
    expect(result.cards).toHaveLength(3)
    expect(result.cards[0]).toEqual({
      front: '¿Qué es un VLAN?',
      back: 'Segmenta la capa 2',
      hint: 'Pista',
      topicId: null,
    })
  })

  it('reads a legacy zip package and keeps the notetype field order', () => {
    const result = parseApkg(buildLegacyApkg())

    expect(result.layout).toBe('legacy')
    expect(result.cards).toHaveLength(3)
    expect(result.cards[0]!.hint).toBe('Pista 1')
    expect(result.cards[1]!.back).toBe('La puerta de enlace')
  })

  it('still reads a bare SQLite collection', () => {
    const result = parseApkg(buildRawSqliteCollection())

    expect(result.layout).toBe('sqlite')
    expect(result.cards).toEqual([
      { front: 'Front A', back: 'Back A', hint: null, topicId: null },
    ])
  })

  it('rejects a package that only holds the placeholder collection', () => {
    expect(() => parseApkg(buildPlaceholderOnlyApkg())).toThrow(
      /placeholder data, no cards/,
    )
  })

  it('rejects a zip without any Anki collection', () => {
    const pkg = zip({ 'readme.txt': Buffer.from('nada que ver aqui') })

    expect(() => parseApkg(pkg)).toThrow(/no Anki collection in package/)
  })

  it('rejects content that is not a SQLite collection', () => {
    expect(() => parseApkg(Buffer.from('esto no es una coleccion'))).toThrow(
      /not a SQLite database/,
    )
  })

  it('skips notes without a usable front or back', () => {
    const result = parseApkg(
      buildSchema11Collection([
        { front: 'Solo frente', back: '' },
        { front: '', back: 'Solo reverso' },
      ]),
    )

    expect(result.cards).toHaveLength(0)
    expect(result.skipped).toBe(2)
  })

  it('falls back to the first two fields when the notetype uses other field names', () => {
    const result = parseApkg(
      buildSchema11Collection(
        [
          { front: 'Pregunta A', back: 'Respuesta A' },
          { front: 'Pregunta B', back: 'Respuesta B', hint: 'pista' },
        ],
        { fieldNames: ['Pregunta', 'Respuesta', 'Extra'] },
      ),
    )

    expect(result.cards).toHaveLength(2)
    expect(result.cards[0]).toEqual({
      front: 'Pregunta A',
      back: 'Respuesta A',
      hint: null,
      topicId: null,
    })
  })

  it('decodes nested UInt32Value ord for swapped fields and proto3-zero ord without col table', () => {
    const varint = (value: number): Buffer => {
      const bytes: number[] = []
      let rest = value
      do {
        const byte = rest & 0x7f
        rest = Math.floor(rest / 128)
        bytes.push(rest > 0 ? byte | 0x80 : byte)
      } while (rest > 0)
      return Buffer.from(bytes)
    }
    const tag = (field: number, wireType: number): Buffer => varint(field * 8 + wireType)
    const len = (bytes: Buffer): Buffer => Buffer.concat([varint(bytes.length), bytes])
    const fieldMsg = (ordBytes: Buffer, name: string): Buffer =>
      Buffer.concat([
        tag(8, 2),
        len(
          Buffer.concat([
            tag(1, 2),
            len(ordBytes),
            tag(2, 2),
            len(Buffer.from(name, 'utf-8')),
          ]),
        ),
      ])

    const buildNoColSchema18 = (config: Buffer, flds: string): Buffer => {
      const mem = new Database(':memory:')
      mem.exec(
        'create table notes (id integer primary key, guid text, ntid integer, flds text, tags text)',
      )
      mem.exec(
        'create table notetypes (id integer primary key, name text, mtime_secs integer, usn integer, config blob)',
      )
      mem
        .prepare('insert into notetypes values (?, ?, ?, ?, ?)')
        .run(1, 'Custom Basic', 1700000000, -1, config)
      mem
        .prepare('insert into notes values (?, ?, ?, ?, ?)')
        .run(1, 'guid-1', 1, flds, '')
      return Buffer.from(mem.serialize())
    }

    // Swapped fields in protobuf: ord=1 ('Front') stored before ord=0 ('Back').
    const swappedConfig = Buffer.concat([
      fieldMsg(Buffer.concat([tag(1, 0), varint(1)]), 'Front'),
      fieldMsg(Buffer.concat([tag(1, 0), varint(0)]), 'Back'),
    ])
    const swappedPkg = zip({
      'collection.anki21b': zstdCompressSync(
        buildNoColSchema18(swappedConfig, 'BackValue\x1fFrontValue'),
      ),
    })
    const swappedResult = parseApkg(swappedPkg)
    expect(swappedResult.cards).toEqual([
      { front: 'FrontValue', back: 'BackValue', hint: null, topicId: null },
    ])

    // Proto3-zero UInt32Value: empty length-delimited message (0x0a 0x00) means ord=0.
    const protoZeroConfig = Buffer.concat([
      fieldMsg(Buffer.concat([tag(1, 0), varint(1)]), 'Back'),
      fieldMsg(Buffer.alloc(0), 'Front'),
    ])
    const protoZeroPkg = zip({
      'collection.anki21b': zstdCompressSync(
        buildNoColSchema18(protoZeroConfig, 'ZeroFront\x1fOneBack'),
      ),
    })
    const protoZeroResult = parseApkg(protoZeroPkg)
    expect(protoZeroResult.cards).toEqual([
      { front: 'ZeroFront', back: 'OneBack', hint: null, topicId: null },
    ])

    // Empty config with no col table does not throw "no such table: col".
    const noConfigPkg = zip({
      'collection.anki21b': zstdCompressSync(
        buildNoColSchema18(Buffer.alloc(0), 'FallbackFront\x1fFallbackBack'),
      ),
    })
    const noConfigResult = parseApkg(noConfigPkg)
    expect(noConfigResult.cards).toEqual([
      { front: 'FallbackFront', back: 'FallbackBack', hint: null, topicId: null },
    ])
  })

  it('rejects zstd and zip decompression bombs exceeding APKG_MAX_DECOMPRESSED_BYTES', () => {
    const zstdBomb = zstdCompressSync(Buffer.alloc(APKG_MAX_DECOMPRESSED_BYTES + 1024))
    expect(() => parseApkg(zstdBomb)).toThrow(/maximum uncompressed size/i)

    const zipWrappedZstdBomb = zip({ 'collection.anki21b': zstdBomb })
    expect(() => parseApkg(zipWrappedZstdBomb)).toThrow(/maximum uncompressed size/i)

    // Craft a ZIP claiming uncompressed originalSize > cap so unzipSync filter rejects before allocating.
    const fakeZip = Buffer.from(zip({ 'collection.anki21': Buffer.from('tiny') }))
    const oversized = APKG_MAX_DECOMPRESSED_BYTES + 4096
    for (let i = 0; i <= fakeZip.length - 4; i += 1) {
      if (fakeZip.readUInt32LE(i) === 0x02014b50) {
        fakeZip.writeUInt32LE(oversized, i + 24)
      }
    }
    expect(() => parseApkg(fakeZip)).toThrow(/maximum uncompressed size/i)
  })
})

describe('readProtoFields', () => {
  it('throws on truncated wire type 5 (32-bit) and wire type 1 (64-bit) payloads', () => {
    // Tag: field 1, wireType 5 -> (1 << 3) | 5 = 0x0d, only 2 bytes remaining (< 4)
    expect(() => readProtoFields(Buffer.from([0x0d, 0x01, 0x02]))).toThrow(
      /truncated protobuf payload/,
    )
    // Tag: field 1, wireType 1 -> (1 << 3) | 1 = 0x09, only 4 bytes remaining (< 8)
    expect(() => readProtoFields(Buffer.from([0x09, 0x01, 0x02, 0x03, 0x04]))).toThrow(
      /truncated protobuf payload/,
    )
  })
})
