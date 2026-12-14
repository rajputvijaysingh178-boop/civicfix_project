from models.category import Category

def get_complaint_routing(category: Category) -> tuple[int | None, str]:
    priority = "high" if category.name == "water_leak" else "medium"
    return category.default_department_id, priority