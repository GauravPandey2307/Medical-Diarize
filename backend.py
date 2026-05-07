from fastapi import FastAPI
import socketio
import uvicorn
import httpx
import uuid

# Initialize Socket.IO FIRST with specific origins
sio = socketio.AsyncServer(
    async_mode='asgi',
    cors_allowed_origins="http://localhost:5173"  # Specific origin only
)

# Then create FastAPI app
app = FastAPI()

# Mount Socket.IO app (remove FastAPI CORS middleware completely)
app.mount("/", socketio.ASGIApp(sio))
conversation_context = {}

async def analyze_speaker(text, session_id):
    context = conversation_context.get(session_id, [])
    
    prompt = f"""Analyze this medical conversation snippet and identify the speaker:
    Previous context: {context[-2:] if len(context) > 2 else ''}
    Current text: "{text}"
    Respond ONLY with 'Doctor' or 'Patient'!"""

    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                'http://localhost:11434/api/generate',
                json={
                    'model': 'phi3:latest',
                    'prompt': prompt,
                    'stream': False
                },
                timeout=3.0
            )
            speaker = response.json()['response'].strip()
            
            # Update context
            if session_id not in conversation_context:
                conversation_context[session_id] = []
            conversation_context[session_id].append({
                'text': text,
                'speaker': speaker
            })
            
            return speaker
    except Exception as e:
        print(f"Error analyzing speaker: {e}")
        return "Unknown"

@sio.event
async def connect(sid, environ):
    print(f"Client connected: {sid}")

@sio.event
async def disconnect(sid):
    print(f'Client disconnected: {sid}')

@sio.event
async def interim_transcript(sid, data):
    await sio.emit('interim_result', {
        'id': str(uuid.uuid4()),
        **data,
        'speaker': '...'
    })

@sio.event
async def final_transcript(sid, data):
    try:
        speaker = await analyze_speaker(data['text'], sid)
        await sio.emit('update_transcript', {
            'id': str(uuid.uuid4()),
            **data,
            'speaker': speaker
        })
    except Exception as e:
        print(f"Error processing final transcript: {e}")

if __name__ == '__main__':
    uvicorn.run(app, host='0.0.0.0', port=8000)