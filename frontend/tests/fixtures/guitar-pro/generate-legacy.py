from __future__ import annotations

import struct
from pathlib import Path

OUT = Path(__file__).resolve().parent


def i32(value: int) -> bytes:
    return struct.pack('<i', value)


def u16(value: int) -> bytes:
    return struct.pack('<H', value)


def gp_str_unused(text: str, encoding: str) -> bytes:
    data = text.encode(encoding)
    return b'\0\0\0\0' + bytes([len(data)]) + data


def gp_str_byte_field(text: str, length: int, encoding: str) -> bytes:
    data = text.encode(encoding)
    assert len(data) <= length
    return bytes([len(data)]) + data + b'\0' * (length - len(data))


def gp_str_int_byte(text: str, encoding: str) -> bytes:
    data = text.encode(encoding)
    return i32(len(data) + 1) + b'\0' + data


def make_legacy(
    version: str,
    bars: list[list[tuple[int, int]]],
    encoding: str = 'windows-1252',
    title: str = 'Café Legacy',
) -> bytes:
    out = bytearray()
    version_string = f'FICHIER GUITAR PRO v{version}'.encode('ascii')
    out += bytes([len(version_string)]) + version_string
    out += b'\0' * (30 - len(version_string))
    major = int(version.split('.')[0])
    version_number = major * 100 + int(version.split('.')[1])
    fields = [title, '', 'Fixture Artist', '', '', '', '', '']
    if major >= 5:
        fields.insert(5, '')
    for field in fields:
        out += gp_str_unused(field, encoding)
    out += i32(0)  # notice lines
    if version_number < 500:
        out += b'\0'  # global triplet feel
    if version_number >= 400:
        out += i32(0)  # lyrics track
        for _ in range(5):
            out += i32(0) + i32(0)  # startBar, empty text
    if version_number >= 510:
        out += b'\0' * 19
    if version_number >= 500:
        out += b'\0' * 28
        out += u16(0)
        for _ in range(10):
            out += gp_str_int_byte('', encoding)
        out += gp_str_int_byte('', encoding)  # initial tempo label
    out += i32(120)  # tempo
    if version_number >= 510:
        out += b'\0'
    out += i32(0)
    if version_number >= 400:
        out += b'\0'
    for _ in range(4 * 16):
        out += i32(25) + bytes([100, 64, 0, 0, 0, 0]) + b'\0\0'
    if version_number >= 500:
        for _ in range(19):
            out += struct.pack('<h', -1)
        out += b'\0' * 4
    out += i32(len(bars)) + i32(1)  # master bar count, track count
    for index, _ in enumerate(bars):
        flags = 3  # time signature numerator + denominator
        if major == 5 and index == 0:
            flags |= 4  # repeat start
        if major == 5 and index == len(bars) - 1:
            flags |= 8  # repeat end
        out += bytes([flags, 4, 4])
        if major == 5 and (flags & 8):
            out += bytes([2])  # repeat count
        if major < 5 and (flags & 8):
            out += bytes([1])
        if version_number >= 500:
            if flags & 3:
                out += b'\0' * 4
            out += b'\0'  # alternate endings
            out += b'\0\0'  # triplet feel + unused
    out += b'\0'  # track flags
    out += gp_str_byte_field('Guitar', 40, encoding)
    out += i32(6)  # string count
    for tuning_pitch in [64, 59, 55, 50, 45, 40, 0]:
        out += i32(tuning_pitch)
    out += i32(1) + i32(1) + i32(1) + b'\0' * 4  # port/channel/effect/skip
    out += i32(0)  # capo
    out += bytes([0, 0, 0, 255])  # color
    if version_number >= 500:
        out += bytes([1, 0, 0, 0, 0])  # staff flags, 2 bytes, bank, byte
        out += i32(4) + i32(0) + i32(0)  # clef, ?, ?
        out += b'\0' * 10
        out += b'\0\0'
        out += b'\0' * 16  # rse bank
        if version_number >= 510:
            out += b'\0' * 4
            out += gp_str_int_byte('', encoding)
            out += gp_str_int_byte('', encoding)
    for beats in bars:
        if version_number >= 500:
            out += b'\0'  # bar flags/voice mode
        out += i32(len(beats))  # voice 1
        for string_number, fret in beats:
            # GP binary string bit maps to alphaTab string 1 = lowest.
            bit_index = 7 - string_number
            out += b'\0'  # beat flags
            out += struct.pack('<b', 0)  # quarter duration
            out += bytes([1 << bit_index])  # string flags
            out += bytes([48, 0, 5])  # note flags, note type, dynamic (5 -> mf)
            out += struct.pack('<b', fret)
            if version_number >= 500:
                out += b'\0'  # swap accidentals
                out += struct.pack('<h', 0)  # beat flags2
        if version_number >= 500:
            out += i32(0)  # voice 2 empty
    return bytes(out)


BARS_GP34 = [[(6, 0), (5, 2), (4, 2), (3, 0)]] * 2
(OUT / 'legacy-gp3.gp3').write_bytes(make_legacy('3.00', BARS_GP34, title='Café GP3'))
(OUT / 'legacy-gp4.gp4').write_bytes(
    make_legacy(
        '4.00',
        [[(6, 0), (5, 2), (4, 2), (3, 0)], [(6, 3), (5, 2), (4, 0), (3, 2)]],
        title='Café GP4',
    )
)
(OUT / 'legacy-gp5.gp5').write_bytes(
    make_legacy(
        '5.10',
        [[(6, 0), (5, 2), (4, 2), (3, 0)], [(6, 3), (5, 2), (4, 0), (3, 2)]],
        title='Café GP5',
    )
)
print('done')
