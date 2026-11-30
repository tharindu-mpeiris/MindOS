"""Deterministic text chunking for embeddings.

Splits on paragraph boundaries where possible, packing into ~chunk_size
character windows with overlap so context isn't lost across boundaries.
"""
from __future__ import annotations


def chunk_text(text: str, chunk_size: int, overlap: int) -> list[str]:
    text = text.strip()
    if not text:
        return []
    if len(text) <= chunk_size:
        return [text]

    paragraphs = [p.strip() for p in text.split("\n\n") if p.strip()]
    chunks: list[str] = []
    current = ""

    for para in paragraphs:
        if len(current) + len(para) + 2 <= chunk_size:
            current = f"{current}\n\n{para}" if current else para
            continue
        if current:
            chunks.append(current)
        # A single paragraph larger than the window is hard-split.
        if len(para) > chunk_size:
            chunks.extend(_sliding(para, chunk_size, overlap))
            current = ""
        else:
            current = para

    if current:
        chunks.append(current)

    return _apply_overlap(chunks, overlap)


def _sliding(text: str, size: int, overlap: int) -> list[str]:
    step = max(1, size - overlap)
    return [text[i : i + size] for i in range(0, len(text), step)]


def _apply_overlap(chunks: list[str], overlap: int) -> list[str]:
    if overlap <= 0 or len(chunks) <= 1:
        return chunks
    out = [chunks[0]]
    for prev, cur in zip(chunks, chunks[1:], strict=False):
        tail = prev[-overlap:]
        out.append(f"{tail}\n\n{cur}")
    return out
