// app/javascript/controllers/voice_scribe_controller.js
import { Controller } from "@hotwired/stimulus"

// Configure: change if your FastAPI runs on another origin
const FASTAPI_URL = (window.location.hostname === "localhost")
  ? "http://127.0.0.1:8000/transcribe-chunk"
  : "https://your-fastapi-host.example.com/transcribe-chunk"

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
    // recording state
    this.mediaRecorder = null
    this.audioStream = null
    this.isRecording = false
    this.isPaused = false

    // chunk and session tracking
    this.chunkSeq = 0
    // sessionId: unique for the encounter — can be timestamp or server-provided id
    this.sessionId = `sess-${Date.now()}-${Math.floor(Math.random() * 10000)}`

    // aggregated transcript state
    this.transcription = ''
    this.clinicalData = {
      od: { visualAcuity: '', examination: '', diagnosis: '', treatment: '' },
      os: { visualAcuity: '', examination: '', diagnosis: '', treatment: '' },
      general: ''
    }

    this.initializeLucideIcons()
  }

  async toggleRecording() {
    if (this.isRecording) {
      await this.stopRecording()
    } else {
      await this.startRecording()
    }
  }

  async startRecording() {
    // request mic
    try {
      this.audioStream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch (err) {
      console.error("Microphone access error:", err)
      alert("Please allow microphone permission.")
      return
    }

    // Prefer webm/opus for small chunks; fallback to default mime if not supported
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
    this.updateRecordingUI()

    // when a chunk is available we upload it
    this.mediaRecorder.ondataavailable = async (event) => {
      if (!event.data || event.data.size === 0) return
      const chunkBlob = event.data
      const seq = this.chunkSeq++
      // upload chunk asynchronously, but don't block UI
      this.uploadChunk(chunkBlob, seq).catch(err => {
        console.error("uploadChunk failed:", err)
      })
    }

    this.mediaRecorder.onstop = () => {
      // recording stopped; finalization handled elsewhere if needed
      console.log("MediaRecorder stopped")
      this.updateRecordingUI()
    }

    // start and request data every 10s (10000ms)
    const timesliceMs = 10000
    this.mediaRecorder.start(timesliceMs)
    console.log("MediaRecorder started, timeslice:", timesliceMs)
    this.updateRecordingUI()
  }

  async pauseRecording() {
    if (!this.mediaRecorder) return
    if (!this.isPaused) {
      if (this.mediaRecorder.state === "recording") {
        this.mediaRecorder.pause()
        this.isPaused = true
      }
    } else {
      if (this.mediaRecorder.state === "paused") {
        this.mediaRecorder.resume()
        this.isPaused = false
      }
    }
    this.updateRecordingUI()
  }

  async stopRecording() {
    if (this.mediaRecorder && (this.mediaRecorder.state !== "inactive")) {
      this.mediaRecorder.stop()
    }
    if (this.audioStream) {
      // stop all tracks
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
    this.clinicalData = {
      od: { visualAcuity: '', examination: '', diagnosis: '', treatment: '' },
      os: { visualAcuity: '', examination: '', diagnosis: '', treatment: '' },
      general: ''
    }
    this.updateTranscriptionUI()
    this.updateClinicalUI()
  }

  // Upload a chunk to FastAPI
  async uploadChunk(blob, seq) {
    // optional: show uploading indicator
    const uploadingNote = `Uploading chunk ${seq}...`
    console.log(uploadingNote)
    this.statusIndicatorTarget?.classList.remove("hidden")
    this.statusIndicatorTarget.querySelector("span").textContent = uploadingNote

    const fd = new FormData()
    fd.append("session_id", this.sessionId)
    fd.append("seq", seq)
    fd.append("audio_chunk", blob, `chunk-${this.sessionId}-${seq}.webm`) // filename matters to backend

    // If your FastAPI is on a different origin, ensure CORS is configured there
    const resp = await fetch(FASTAPI_URL, {
      method: "POST",
      body: fd
    })

    if (!resp.ok) {
      console.error("Chunk upload failed", resp.status, await resp.text())
      this.statusIndicatorTarget.querySelector("span").textContent = `Upload failed (chunk ${seq})`
      return
    }

    const json = await resp.json()
    // JSON should be: { transcript: "...", final: bool, seq: int }
    if (json.transcript) {
      // append returned transcript text to the aggregated transcript
      this.transcription += (this.transcription ? " " : "") + json.transcript
      this.updateTranscriptionUI()
      // also update clinical mapping (basic rule-based immediate mapping)
      this.updateClinicalData(json.transcript)
    }

    // hide uploading indicator or show next status
    this.statusIndicatorTarget.querySelector("span").textContent = `Uploaded chunk ${seq}`
    setTimeout(() => {
      if (this.isRecording) {
        // revert to "Recording in progress..." while recording
        this.statusIndicatorTarget.querySelector("span").textContent = "Recording in progress..."
      } else {
        this.statusIndicatorTarget.classList.add("hidden")
      }
    }, 900)
  }

  // UI updates: reuses your existing functions
  addTranscription(text) {
    this.transcription += (this.transcription ? " " : "") + text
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

    // show/hide listening indicator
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

  updateClinicalData(text) {
    const lowerText = text.toLowerCase()
    // keep your existing rule based mapping
    if (lowerText.includes('visual acuity') || lowerText.includes('20/')) {
      if (lowerText.includes('right') || lowerText.includes('od')) {
        this.clinicalData.od.visualAcuity = text
      } else if (lowerText.includes('left') || lowerText.includes('os')) {
        this.clinicalData.os.visualAcuity = text
      } else {
        this.clinicalData.od.visualAcuity = text
        this.clinicalData.os.visualAcuity = text
      }
    }

    if (lowerText.includes('fundoscopic') || lowerText.includes('examination') || lowerText.includes('retinopathy')) {
      if (lowerText.includes('bilateral') || lowerText.includes('both eyes')) {
        this.clinicalData.od.examination = text
        this.clinicalData.os.examination = text
      } else {
        this.clinicalData.od.examination = text
      }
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
    // OD
    if (this.odVisualAcuityTarget) this.odVisualAcuityTarget.innerHTML = this.clinicalData.od.visualAcuity || '<span class="text-gray-400 italic">No data captured yet</span>'
    if (this.odExaminationTarget) this.odExaminationTarget.innerHTML = this.clinicalData.od.examination || '<span class="text-gray-400 italic">No data captured yet</span>'
    if (this.odDiagnosisTarget) this.odDiagnosisTarget.innerHTML = this.clinicalData.od.diagnosis || '<span class="text-gray-400 italic">No data captured yet</span>'
    if (this.odTreatmentTarget) this.odTreatmentTarget.innerHTML = this.clinicalData.od.treatment || '<span class="text-gray-400 italic">No data captured yet</span>'

    // OS
    if (this.osVisualAcuityTarget) this.osVisualAcuityTarget.innerHTML = this.clinicalData.os.visualAcuity || '<span class="text-gray-400 italic">No data captured yet</span>'
    if (this.osExaminationTarget) this.osExaminationTarget.innerHTML = this.clinicalData.os.examination || '<span class="text-gray-400 italic">No data captured yet</span>'
    if (this.osDiagnosisTarget) this.osDiagnosisTarget.innerHTML = this.clinicalData.os.diagnosis || '<span class="text-gray-400 italic">No data captured yet</span>'
    if (this.osTreatmentTarget) this.osTreatmentTarget.innerHTML = this.clinicalData.os.treatment || '<span class="text-gray-400 italic">No data captured yet</span>'

    // General
    if (this.generalNotesTarget) this.generalNotesTarget.innerHTML = this.clinicalData.general || '<span class="text-gray-400 italic">No recommendations captured yet</span>'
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

      if (pauseBtn) {
        pauseBtn.classList.remove('hidden')
        pauseBtn.classList.add('flex')
      }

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

      if (pauseBtn) {
        pauseBtn.classList.add('hidden')
        pauseBtn.classList.remove('flex')
      }

      if (statusIndicator) statusIndicator.classList.add('hidden')
      if (recordingStatus) recordingStatus.classList.add('hidden')
    }

    this.initializeLucideIcons()
  }

  initializeLucideIcons() {
    if (typeof lucide !== 'undefined' && lucide.createIcons) {
      try {
        lucide.createIcons()
      } catch (e) { /* ignore */ }
    }
  }

  escapeHtml(unsafe) {
    if (!unsafe) return ''
    return unsafe.replace(/[&<"']/g, function(m) { return ({'&':'&amp;','<':'&lt;','"':'&quot;',"'":'&#039;'}[m]) })
  }
}
