import uuid

from pydantic import BaseModel


class SectionReadsOut(BaseModel):
    chunk_ids: list[uuid.UUID]  # the sections the reader ticked, by their first chunk
