"""
시험 및 실습용 표준 시간 동기화 웹 서버 (Codemetrics Time Sync Server)
- 한국표준과학연구원(KRISS) 및 공용 NTP 서버와 원자시계 수준 정밀 동기화
- 정적 웹 클라이언트(HTML/CSS/JS) 제공 및 고정밀 REST/WebSocket 시간 API 지원
실행 방법: uv run python server.py
"""

import time
import socket
import struct
import asyncio
from pathlib import Path
from typing import Dict, Any, Optional
from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
import uvicorn
import ntplib

STATIC_DIR = Path(__file__).resolve().parent / "statics"

# 국내 공인 NTP 서버 목록 (우선순위 순)
NTP_SERVERS = [
    {"name": "KRISS (한국표준과학연구원)", "host": "time.kriss.re.kr"},
    {"name": "KR NTP Pool (대한민국 공용 풀)", "host": "kr.pool.ntp.org"},
    {"name": "KR NTP Pool 0", "host": "0.kr.pool.ntp.org"},
    {"name": "KR NTP Pool 1", "host": "1.kr.pool.ntp.org"},
    {"name": "KR NTP Pool 2", "host": "2.kr.pool.ntp.org"}
]

class NTPSyncManager:
    def __init__(self):
        self.client = ntplib.NTPClient()
        self.offset: float = 0.0          # 초 단위 오차 (NTP 시간 - 로컬 시스템 시간)
        self.delay: float = 0.0           # 왕복 지연 시간 (초)
        self.last_sync: float = 0.0       # 마지막 동기화 로컬 타임스탬프
        self.active_server_name: str = "미동기화"
        self.active_server_host: str = ""
        self.sync_status: str = "initial" # 'synced', 'error', 'syncing'
        self.error_message: str = ""

    def query_ntp(self) -> bool:
        """NTP 서버들 중 응답 가능한 서버에 질의하여 오차 계산"""
        self.sync_status = "syncing"
        for srv in NTP_SERVERS:
            host = srv["host"]
            name = srv["name"]
            try:
                # version 3 사용 (국내 KRISS 및 공용 서버 호환성 우수)
                response = self.client.request(host, version=3, timeout=2.5)
                self.offset = float(response.offset)
                self.delay = float(response.delay)
                self.last_sync = time.time()
                self.active_server_name = name
                self.active_server_host = host
                self.sync_status = "synced"
                self.error_message = ""
                print(f"[NTP 동기화 성공] 서버: {name} ({host}) | 오차: {self.offset * 1000:+.2f} ms | 지연: {self.delay * 1000:.2f} ms")
                return True
            except Exception as e:
                print(f"[NTP 시도 실패] {host}: {e}")
                continue

        self.sync_status = "error"
        self.error_message = "모든 NTP 서버와 연결할 수 없습니다. 시스템 시간을 기본으로 사용합니다."
        print(f"[NTP 오류] {self.error_message}")
        return False

    def get_synced_time(self) -> float:
        """NTP 오차를 보정한 현재 유닉스 타임스탬프 (초)"""
        return time.time() + self.offset

    def get_status(self) -> Dict[str, Any]:
        return {
            "status": self.sync_status,
            "server_name": self.active_server_name,
            "server_host": self.active_server_host,
            "offset_ms": round(self.offset * 1000, 3),
            "offset_seconds": self.offset,
            "delay_ms": round(self.delay * 1000, 3),
            "last_sync_timestamp": self.last_sync,
            "last_sync_elapsed_sec": round(time.time() - self.last_sync, 1) if self.last_sync > 0 else None,
            "current_system_time": time.time(),
            "current_ntp_time": self.get_synced_time(),
            "error": self.error_message
        }

ntp_manager = NTPSyncManager()

async def background_ntp_worker():
    """5분마다 자동으로 NTP 서버와 재동기화"""
    # 최초 시작 시 즉시 동기화
    await asyncio.to_thread(ntp_manager.query_ntp)
    while True:
        await asyncio.sleep(300)
        await asyncio.to_thread(ntp_manager.query_ntp)

@asynccontextmanager
async def lifespan(app: FastAPI):
    worker_task = asyncio.create_task(background_ntp_worker())
    yield
    worker_task.cancel()

app = FastAPI(title="Exam and Lab Timer Server", lifespan=lifespan)

# CORS 허용 (로컬 파일이나 다른 브라우저 창에서도 접근 가능)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/api/time")
async def get_time(client_time: Optional[float] = None):
    """
    고정밀 시간 동기화 엔드포인트
    Cristian 알고리즘에 필요한 t1(수신), t2(송신) 타임스탬프 제공
    """
    server_recv_time = ntp_manager.get_synced_time()
    system_recv_time = time.time()
    
    # 송신 시점
    server_send_time = ntp_manager.get_synced_time()
    
    return JSONResponse(
        content={
            "server_time": server_send_time,
            "server_recv_time": server_recv_time,
            "server_send_time": server_send_time,
            "system_time": system_recv_time,
            "client_time": client_time,
            "ntp_status": ntp_manager.get_status()
        },
        headers={
            "Cache-Control": "no-cache, no-store, must-revalidate",
            "Pragma": "no-cache",
            "Expires": "0"
        }
    )

@app.post("/api/sync-now")
async def sync_now():
    """수동 즉시 동기화 요청"""
    success = await asyncio.to_thread(ntp_manager.query_ntp)
    return JSONResponse(content={"success": success, "status": ntp_manager.get_status()})

@app.get("/api/status")
async def get_status():
    """서버 동기화 상태 반환"""
    return JSONResponse(content=ntp_manager.get_status())

@app.websocket("/ws/time")
async def websocket_time_endpoint(websocket: WebSocket):
    """저지연 실시간 시간 스트림 WebSocket"""
    await websocket.accept()
    try:
        while True:
            data = {
                "t": ntp_manager.get_synced_time(),
                "offset_ms": round(ntp_manager.offset * 1000, 2),
                "server": ntp_manager.active_server_name
            }
            await websocket.send_json(data)
            await asyncio.sleep(1.0)
    except WebSocketDisconnect:
        pass
    except Exception:
        pass

# 정적 파일 서빙 (statics 디렉토리)
if STATIC_DIR.exists():
    app.mount("/statics", StaticFiles(directory=str(STATIC_DIR)), name="statics")

@app.get("/")
async def read_index():
    return FileResponse(STATIC_DIR / "index.html")

@app.get("/style.css")
async def read_css():
    return FileResponse(STATIC_DIR / "style.css", media_type="text/css")

@app.get("/app.js")
async def read_js():
    return FileResponse(STATIC_DIR / "app.js", media_type="application/javascript")

def main():
    print("=" * 60)
    print("시험 및 실습용 표준 시간 동기화 타이머 서버")
    print("접속 주소: http://localhost:8000")
    print("외부 접속: http://<본인IP>:8000")
    print("=" * 60)
    uvicorn.run(app, host="0.0.0.0", port=8000, log_level="info")

if __name__ == "__main__":
    main()
