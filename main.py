import os
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import create_engine, text

from routers.admin import router as admin_router
from routers.analytics import router as analytics_router
from routers.auth import router as auth_router
from routers.authority import router as authority_router
from routers.category import router as category_router
from routers.complaint import router as complaint_router
from routers.complaint_assistant import router as complaint_assistant_router
from routers.notification_service import router as notification_router

load_dotenv(Path(__file__).parent / ".env")

database_url = os.environ["DATABASE_URL"]

# SQLAlchemy needs the psycopg driver name in the URL.
if database_url.startswith("postgresql://"):
    database_url = database_url.replace(
        "postgresql://",
        "postgresql+psycopg://",
        1,
    )

engine = create_engine(
    database_url,
    connect_args={"sslmode": "require"},
    pool_pre_ping=True,
)

app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "https://civicfix-project-taupe.vercel.app",
    ],
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept"],
    allow_credentials=False,
)

app.include_router(auth_router, prefix="/api/v1")
app.include_router(category_router, prefix="/api/v1")
app.include_router(complaint_router, prefix="/api/v1")
app.include_router(authority_router, prefix="/api/v1")
app.include_router(analytics_router, prefix="/api/v1")
app.include_router(notification_router, prefix="/api/v1")
app.include_router(admin_router, prefix="/api/v1")
app.include_router(complaint_assistant_router, prefix="/api/v1")


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/api/v1/health")
def prefixed_health():
    return {"status": "ok"}


@app.get("/health/db")
def check_database():
    with engine.connect() as connection:
        result = connection.execute(
            text("SELECT current_database(), current_user")
        ).one()

    return {
        "database": result[0],
        "connected_as": result[1],
    }