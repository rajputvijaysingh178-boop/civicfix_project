from pydantic import BaseModel, ConfigDict, Field


class CategoryCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)


class CategoryRoutingUpdate(BaseModel):
    default_department_id: int | None = Field(default=None, gt=0)


class CategoryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    default_department_id: int | None = None


class RoutedUnassignedComplaintsOut(BaseModel):
    category_id: int
    department_id: int
    routed_count: int
    
