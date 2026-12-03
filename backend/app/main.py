
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

import app.db_tables
from app.database import Base, engine
from app import db_tables

from app.auth.router import router as auth_router
from app.chat.router import router as chat_router
from app.consent.router import router as consent_router
from app.therapist.router import router as therapist_router
from app.admin.router import router as admin_router
from app.knowledge_base_router import router as knowledge_base_router

app = FastAPI(title="Mental Health App API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "https://mental-health-app-iota-weld.vercel.app",
    ],
    allow_origin_regex=r"https://mental-health-[a-z0-9-]+-anchored-support-services\.vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(chat_router)
app.include_router(consent_router)
app.include_router(therapist_router)
app.include_router(admin_router)
app.include_router(knowledge_base_router)


@app.get("/health")
def health_check():
    return {"status": "server is alive"}
