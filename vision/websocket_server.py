import asyncio

from websockets.asyncio.server import serve


clients = set()


async def handler(websocket):
    clients.add(websocket)
    print("Browser connected")
    try:
        async for message in websocket:
            print("Received:", message)
    finally:
        clients.remove(websocket)
        print("Browser disconnected")


async def main():
    async with serve(handler, "localhost", 8765):
        print("WebSocket server running on ws://localhost:8765")
        await asyncio.Future()


if __name__ == "__main__":
    asyncio.run(main())
