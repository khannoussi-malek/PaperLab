from pydantic import BaseModel, ConfigDict


class ReadingTallyOut(BaseModel):
    """How the reader checked the AI on one paper, each count with its base (M87)."""

    model_config = ConfigDict(from_attributes=True)

    questions: int
    checked: int
    checked_with_miss: int
    marks: int
    marks_kept: int
    marks_recoloured: int
    marks_dropped: int
    lines_offered: int
    lines_dropped: int
