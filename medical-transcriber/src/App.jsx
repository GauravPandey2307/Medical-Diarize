import { useState, useEffect, useRef } from 'react'
import { FaMicrophone, FaMicrophoneSlash } from 'react-icons/fa'
import io from 'socket.io-client'

const socket = io('http://localhost:8000', {
  withCredentials: true,
  transports: ['websocket']
});

export default function App() {
  const [isListening, setIsListening] = useState(false)
  const [finalTranscripts, setFinalTranscripts] = useState([])
  const [interimTranscripts, setInterimTranscripts] = useState([])
  const recognition = useRef(null)
  const sessionStart = useRef(null)

  useEffect(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SpeechRecognition) {
      alert('Speech recognition not supported!')
      return
    }

    recognition.current = new SpeechRecognition()
    recognition.current.continuous = true
    recognition.current.interimResults = true
    recognition.current.lang = 'en-US'

    recognition.current.onresult = (event) => {
      const results = Array.from(event.results)
      const current = results[results.length - 1]
      
      // Always show interim results immediately
      const interim = current[0].transcript
      if (!current.isFinal) {
        const newEntry = {
          text: interim,
          timestamp: getCurrentTimestamp(),
          id: Date.now() // Unique ID for interim entries
        }
        setInterimTranscripts(prev => [...prev, newEntry])
        socket.emit('interim_transcript', newEntry)
        return
      }

      // Handle final result
      const finalText = results
        .filter(result => result.isFinal)
        .map(result => result[0].transcript)
        .join(' ')

      const finalEntry = {
        text: finalText,
        timestamp: getCurrentTimestamp(),
        id: Date.now()
      }
      
      // Clear interim and send final
      setInterimTranscripts([])
      socket.emit('final_transcript', finalEntry)
    }

    recognition.current.onerror = console.error
  }, [])

  useEffect(() => {
    // Handle classified updates
    socket.on('update_transcript', (classified) => {
      setFinalTranscripts(prev => [...prev, classified])
      // Remove corresponding interim entry if exists
      setInterimTranscripts(prev => 
        prev.filter(t => t.text !== classified.text)
      )
    })

    // Handle server-side interim processing
    socket.on('interim_result', (serverInterim) => {
      setInterimTranscripts(prev => [
        ...prev.filter(t => t.id !== serverInterim.id),
        serverInterim
      ])
    })

    return () => {
      socket.off('update_transcript')
      socket.off('interim_result')
    }
  }, [])

  const getCurrentTimestamp = () => {
    if (!sessionStart.current) return '00:00'
    const elapsed = Date.now() - sessionStart.current
    const minutes = Math.floor(elapsed / 60000).toString().padStart(2, '0')
    const seconds = ((elapsed % 60000) / 1000).toFixed(0).padStart(2, '0')
    return `${minutes}:${seconds}`
  }

  const toggleListening = () => {
    if (!isListening) {
      sessionStart.current = Date.now()
      recognition.current.start()
    } else {
      recognition.current.stop()
      setInterimTranscripts([]) // Clear interim on stop
    }
    setIsListening(!isListening)
  }

  return (
    <div className="container">
      <button onClick={toggleListening} className={`control-btn ${isListening ? 'listening' : ''}`}>
        {isListening ? <FaMicrophoneSlash /> : <FaMicrophone />}
        {isListening ? ' Stop Recording' : ' Start Recording'}
      </button>

      <div className="transcript-box">
        {/* Classified Transcripts */}
        {finalTranscripts.map((entry) => (
          <div key={entry.id} className={`transcript-entry ${entry.speaker?.toLowerCase()}`}>
            <span className="timestamp">[{entry.timestamp}]</span>
            <span className="speaker">{entry.speaker}:</span>
            <span className="text">{entry.text}</span>
          </div>
        ))}

        {/* Unclassified Interim Transcripts */}
        {interimTranscripts.map((entry) => (
          <div key={entry.id} className="transcript-entry unclassified">
            <span className="timestamp">[{entry.timestamp}]</span>
            <span className="text">
              {entry.text}
              <span className="typing-indicator"> (processing...)</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}