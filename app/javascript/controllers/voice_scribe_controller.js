// app/javascript/controllers/voice_scribe_controller.js
import { Controller } from "@hotwired/stimulus"
import consumer from "../channels/consumer"
import createTranscriptionSubscription from "../channels/transcriptions_channel"

// Configure FastAPI URL
const FASTAPI_URL = (window.location.hostname === "localhost")
  ? "http://127.0.0.1:8000/ingest-audio-chunk"
  : "http://127.0.0.1:8000/ingest-audio-chunk"

const TOKEN = "maxy123"
const DOCTOR_ID = "oph123"
const PATIENT_ID = "pt456"

export default class extends Controller {
  static targets = [
    "recordBtn", "pauseBtn", "resetBtn",
    "statusIndicator", "recordingStatus",
    "transcriptionArea", "transcriptionContent", "listeningIndicator",
    "odVisualAcuity", "odExamination", "odDiagnosis", "odTreatment",
    "osVisualAcuity", "osExamination", "osDiagnosis", "osTreatment",
    "generalNotes"
  ]

  connect() {
    console.log("✅ VoiceScribeController connected")

    this.mediaRecorder = null
    this.audioStream = null
    this.isRecording = false
    this.isPaused = false

    this.chunkSeq = 0
    this.sessionId = `sess-${Date.now()}-${Math.floor(Math.random() * 10000)}`

    this.transcription = ''
    this.recordedChunks = [] // store chunks for final merge
    this.clinicalData = {
      od: { visualAcuity: '', examination: '', diagnosis: '', treatment: '' },
      os: { visualAcuity: '', examination: '', diagnosis: '', treatment: '' },
      general: ''
    }

    this.initializeLucideIcons()

    this.subscription = createTranscriptionSubscription((data) => {
      if (data.meta) {
        data.patient_id = data.meta.patient_id || data.patient_id
        data.doctor_id = data.meta.doctor_id || data.doctor_id
        data.transcribed_cleaned_text = data.meta.transcribed_cleaned_text || data.transcribed_cleaned_text
      }
    
      console.log("WebSocket data received:", data)

      if (data.transcribed_cleaned_text) {
        this.replaceTranscription(data.transcribed_cleaned_text)
      }
      

      // data may contain structured JSON from LLM
      if (data?.right_eye || data?.left_eye) {
        this.updateClinicalDataFromJson(data)
      } 
      // fallback to raw transcription text
      else if (data.note?.subjective) {
        const text = data.note.subjective
        // this.addTranscription(text)
        this.updateClinicalData(text)
      }
    })
  }

  async toggleRecording() {
    if (this.isRecording) await this.stopRecording()
    else await this.startRecording()
  }

  async startRecording() {
    try {
      this.audioStream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch (err) {
      console.error("Microphone access error:", err)
      alert("Please allow microphone permission.")
      return
    }

    const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
      ? "audio/webm;codecs=opus"
      : (MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "")

    try {
      this.mediaRecorder = new MediaRecorder(this.audioStream, mime ? { mimeType: mime } : undefined)
    } catch (err) {
      console.error("MediaRecorder init failed:", err)
      alert("Recording not supported in this browser.")
      return
    }

    this.chunkSeq = 0
    this.isRecording = true
    this.isPaused = false
    this.recordedChunks = [] // reset for new session
    this.updateRecordingUI()

    const timesliceMs = 10000
    this.mediaRecorder.ondataavailable = async (event) => {
      if (!event.data || event.data.size === 0) return
      this.recordedChunks.push(event.data) // store chunk
      const seq = this.chunkSeq++

      // Only call FastAPI for seq 0 (first) or seq >= 10000 (final)
      if (seq === 0 || seq >= 10000) {
        this.uploadChunk(event.data, seq).catch(err => console.error("uploadChunk failed:", err))
      }
      // this.uploadChunk(event.data, seq).catch(err => console.error("uploadChunk failed:", err))


    }

    this.mediaRecorder.onstop = () => {
      console.log("MediaRecorder stopped")
      this.updateRecordingUI()
      // merge chunks and upload final WebM
      if (this.recordedChunks.length > 0) {
        const finalBlob = new Blob(this.recordedChunks, { type: 'audio/webm;codecs=opus' })
        this.uploadFinalBlob(finalBlob)
      }
    }

    this.mediaRecorder.start(timesliceMs)
    console.log("MediaRecorder started, timeslice:", timesliceMs)
  }

  async pauseRecording() {
    if (!this.mediaRecorder) return
    if (!this.isPaused && this.mediaRecorder.state === "recording") {
      this.mediaRecorder.pause()
      this.isPaused = true
    } else if (this.isPaused && this.mediaRecorder.state === "paused") {
      this.mediaRecorder.resume()
      this.isPaused = false
    }
    this.updateRecordingUI()
  }

  async stopRecording() {
    if (this.mediaRecorder && this.mediaRecorder.state !== "inactive") this.mediaRecorder.stop()
    if (this.audioStream) {
      this.audioStream.getTracks().forEach(t => t.stop())
      this.audioStream = null
    }
    this.mediaRecorder = null
    this.isRecording = false
    this.isPaused = false
    this.updateRecordingUI()
  }

  async resetSession() {
    await this.stopRecording()
    this.chunkSeq = 0
    this.sessionId = `sess-${Date.now()}-${Math.floor(Math.random() * 10000)}`
    this.transcription = ''
    this.recordedChunks = []
    this.clinicalData = {
      od: { visualAcuity: '', examination: '', diagnosis: '', treatment: '' },
      os: { visualAcuity: '', examination: '', diagnosis: '', treatment: '' },
      general: ''
    }
    this.updateTranscriptionUI()
    this.updateClinicalUI()
  }

  async uploadChunk(blob, seq) {
    const status = this.statusIndicatorTarget
    if (status) {
      const span = status.querySelector("span")
      if (span) span.textContent = `Uploading chunk ${seq}...`
      status.classList.remove("hidden")
    }

    const fd = new FormData()
    fd.append("session_id", this.sessionId)
    fd.append("chunk_index", seq)
    fd.append("file", blob, `chunk-${this.sessionId}-${seq}.webm`)
    fd.append('mime_type', "audio/webm")
    fd.append('doctor_id', DOCTOR_ID)
    fd.append('patient_id', PATIENT_ID)
    fd.append('sent_at', new Date().toISOString())

    const resp = await fetch(FASTAPI_URL, { method: "POST", body: fd, headers: { 'Authorization': `Bearer ${TOKEN}` } })

    if (!resp.ok) {
      console.error("Chunk upload failed", resp.status, await resp.text())
      if (status) status.querySelector("span").textContent = `Upload failed (chunk ${seq})`
      return
    }

    const json = await resp.json()
    if (json.transcript) {
      this.transcription += (this.transcription ? " " : "") + json.transcript
      this.updateTranscriptionUI()
      this.updateClinicalData(json.transcript)
    }

    if (status) {
      const span = status.querySelector("span")
      if (span) span.textContent = `Uploaded chunk ${seq}`
      setTimeout(() => {
        if (this.isRecording) {
          if (span) span.textContent = "Recording in progress..."
        } else status.classList.add("hidden")
      }, 900)
    }
  }

  async uploadFinalBlob(blob) {
    console.log("Uploading final merged blob...")
  
    const fd = new FormData()
    fd.append("session_id", this.sessionId)
    fd.append("chunk_index", 10000)   // <-- important
    fd.append("file", blob, `session-${this.sessionId}.webm`)
    fd.append('mime_type', "audio/webm")
    fd.append('doctor_id', DOCTOR_ID)
    fd.append('patient_id', PATIENT_ID)
    fd.append('sent_at', new Date().toISOString())
  
    const resp = await fetch(FASTAPI_URL, {
      method: "POST",
      body: fd,
      headers: { 'Authorization': `Bearer ${TOKEN}` }
    })
  
    if (!resp.ok) {
      console.error("Final upload failed", resp.status, await resp.text())
      return
    }
  
    console.log("✅ Final merged WebM uploaded successfully")
  }

  addTranscription(text) {
    this.transcription += (this.transcription ? " " : "") + text
    this.updateTranscriptionUI()
  }


  replaceTranscription(text) {
    // Replace the current transcription with new text
    this.transcription = text
    this.updateTranscriptionUI()
  }

  updateTranscriptionUI() {
    if (!this.transcription) {
      this.transcriptionContentTarget.innerHTML = `
        <div class="flex items-center justify-center h-full text-center">
          <div class="text-gray-500">
            <i data-lucide="mic" class="h-12 w-12 mx-auto mb-4 opacity-50"></i>
            <p class="text-lg mb-2 text-gray-700">Ready to transcribe</p>
            <p class="text-sm">Click "Start Recording" to begin voice transcription</p>
          </div>
        </div>
      `
    } else {
      this.transcriptionContentTarget.innerHTML = `
        <div class="prose prose-sm max-w-none">
          <p class="text-gray-800 leading-relaxed whitespace-pre-wrap text-base">${this.escapeHtml(this.transcription)}</p>
        </div>
      `
    }

    if (this.isRecording && !this.isPaused) {
      this.listeningIndicatorTarget.classList.remove('hidden')
    } else {
      this.listeningIndicatorTarget.classList.add('hidden')
    }

    this.initializeLucideIcons()
    if (this.transcriptionAreaTarget) {
      this.transcriptionAreaTarget.scrollTop = this.transcriptionAreaTarget.scrollHeight
    }
  }


  updateClinicalDataFromJson(json) {
    if (!json) return
  
    const rightEye = json.right_eye || {}
    const leftEye = json.left_eye || {}
  
    this.clinicalData.od.visualAcuity = rightEye.refraction?.visual_acuity || ''
    this.clinicalData.od.examination = (rightEye.examination || []).join('; ')
    this.clinicalData.od.diagnosis = (rightEye.diagnosis || []).join('; ')
    this.clinicalData.od.treatment = (rightEye.treatment_plan || []).join('; ')
  
    this.clinicalData.os.visualAcuity = leftEye.refraction?.visual_acuity || ''
    this.clinicalData.os.examination = (leftEye.examination || []).join('; ')
    this.clinicalData.os.diagnosis = (leftEye.diagnosis || []).join('; ')
    this.clinicalData.os.treatment = (leftEye.treatment_plan || []).join('; ')
  
    this.updateClinicalUI()
    console.log("🔍 Updated clinical data from JSON:", this.clinicalData)
  }

  updateClinicalData(text) {
    const lowerText = text.toLowerCase()
    if (lowerText.includes('visual acuity') || lowerText.includes('20/')) {
      if (lowerText.includes('right') || lowerText.includes('od')) this.clinicalData.od.visualAcuity = text
      else if (lowerText.includes('left') || lowerText.includes('os')) this.clinicalData.os.visualAcuity = text
      else { this.clinicalData.od.visualAcuity = text; this.clinicalData.os.visualAcuity = text }
    }

    if (lowerText.includes('fundoscopic') || lowerText.includes('examination') || lowerText.includes('retinopathy')) {
      if (lowerText.includes('bilateral') || lowerText.includes('both eyes')) {
        this.clinicalData.od.examination = text
        this.clinicalData.os.examination = text
      } else this.clinicalData.od.examination = text
    }

    if (lowerText.includes('diabetic retinopathy') || lowerText.includes('diagnosis') || lowerText.includes('cataract')) {
      this.clinicalData.od.diagnosis = text
      this.clinicalData.os.diagnosis = text
    }

    if (lowerText.includes('recommend') || lowerText.includes('advised') || lowerText.includes('follow-up')) {
      this.clinicalData.general = text
    }

    this.updateClinicalUI()
    console.log("🔍 Clinical Data:", this.clinicalData)
  }

  updateClinicalUI() {
    const updateOrFallback = (target, value, fallback) => {
      if (target) target.innerHTML = value || fallback
    }

    // OD
    updateOrFallback(this.odVisualAcuityTarget, this.clinicalData.od.visualAcuity, '<span class="text-gray-400 italic">No data captured yet</span>')
    updateOrFallback(this.odExaminationTarget, this.clinicalData.od.examination, '<span class="text-gray-400 italic">No data captured yet</span>')
    updateOrFallback(this.odDiagnosisTarget, this.clinicalData.od.diagnosis, '<span class="text-gray-400 italic">No data captured yet</span>')
    updateOrFallback(this.odTreatmentTarget, this.clinicalData.od.treatment, '<span class="text-gray-400 italic">No data captured yet</span>')

    // OS
    updateOrFallback(this.osVisualAcuityTarget, this.clinicalData.os.visualAcuity, '<span class="text-gray-400 italic">No data captured yet</span>')
    updateOrFallback(this.osExaminationTarget, this.clinicalData.os.examination, '<span class="text-gray-400 italic">No data captured yet</span>')
    updateOrFallback(this.osDiagnosisTarget, this.clinicalData.os.diagnosis, '<span class="text-gray-400 italic">No data captured yet</span>')
    updateOrFallback(this.osTreatmentTarget, this.clinicalData.os.treatment, '<span class="text-gray-400 italic">No data captured yet</span>')

    // General
    updateOrFallback(this.generalNotesTarget, this.clinicalData.general, '<span class="text-gray-400 italic">No recommendations captured yet</span>')
  }

  updateRecordingUI() {
    const recordBtn = this.recordBtnTarget
    const pauseBtn = this.pauseBtnTarget
    const statusIndicator = this.statusIndicatorTarget
    const recordingStatus = this.recordingStatusTarget

    if (this.isRecording) {
      recordBtn.className = 'gap-2 px-6 py-3 rounded-lg font-medium transition-colors bg-red-600 hover:bg-red-700 text-white flex items-center'
      const icon = recordBtn.querySelector('[data-lucide]')
      if (icon) icon.setAttribute('data-lucide', 'mic-off')
      const span = recordBtn.querySelector('span')
      if (span) span.textContent = this.isPaused ? 'Resume Recording' : 'Stop Recording'

      if (pauseBtn) { pauseBtn.classList.remove('hidden'); pauseBtn.classList.add('flex') }
      if (statusIndicator) statusIndicator.classList.remove('hidden')
      if (recordingStatus) recordingStatus.classList.remove('hidden')

      if (statusIndicator) {
        const st = statusIndicator.querySelector('span')
        if (st) st.textContent = this.isPaused ? 'Recording paused' : 'Recording in progress...'
      }
    } else {
      recordBtn.className = 'gap-2 px-6 py-3 rounded-lg font-medium transition-colors bg-blue-600 hover:bg-blue-700 text-white flex items-center'
      const icon = recordBtn.querySelector('[data-lucide]')
      if (icon) icon.setAttribute('data-lucide', 'mic')
      const span = recordBtn.querySelector('span')
      if (span) span.textContent = 'Start Recording'

      if (pauseBtn) { pauseBtn.classList.add('hidden'); pauseBtn.classList.remove('flex') }
      if (statusIndicator) statusIndicator.classList.add('hidden')
      if (recordingStatus) recordingStatus.classList.add('hidden')
    }

    this.initializeLucideIcons()
  }

  initializeLucideIcons() {
    if (typeof lucide !== 'undefined' && lucide.createIcons) {
      try { lucide.createIcons() } catch (e) { /* ignore */ }
    }
  }

  escapeHtml(unsafe) {
    if (!unsafe) return ''
    return unsafe.replace(/[&<"']/g, m => ({'&':'&amp;','<':'&lt;','"':'&quot;',"'":'&#039;'}[m]))
  }
}
