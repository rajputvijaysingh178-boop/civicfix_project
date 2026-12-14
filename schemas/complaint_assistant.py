from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


PrioritySuggestion = Literal["other", "medium", "high", "urgent"]


class GeminiComplaintSuggestion(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    visible_issue: str = Field(min_length=1, max_length=100)
    unclear: bool
    category_id: int | None
    priority: PrioritySuggestion | None
    department_id: int | None


class ComplaintAssistantOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    visible_issue: str = Field(min_length=1, max_length=100)
    unclear: bool
    category_id: int | None
    category_name: str | None
    priority: PrioritySuggestion | None
    suggested_department_id: int | None
    suggested_department_name: str | None
    mapped_department_id: int | None
    mapped_department_name: str | None
    assistant_message: str = Field(min_length=1, max_length=800)

    @model_validator(mode="after")
    def validate_suggestions(self):
        if self.unclear:
            if any(
                value is not None
                for value in (
                    self.category_id,
                    self.category_name,
                    self.priority,
                    self.suggested_department_id,
                    self.suggested_department_name,
                    self.mapped_department_id,
                    self.mapped_department_name,
                )
            ):
                raise ValueError("Unclear images cannot include category suggestions.")
            return self

        if self.category_id is None or self.category_name is None or self.priority is None:
            raise ValueError("Clear images must include category and priority suggestions.")
        if (self.suggested_department_id is None) != (self.suggested_department_name is None):
            raise ValueError("Suggested department ID and name must both be present or both be absent.")
        if (self.mapped_department_id is None) != (self.mapped_department_name is None):
            raise ValueError("Mapped department ID and name must both be present or both be absent.")
        return self
