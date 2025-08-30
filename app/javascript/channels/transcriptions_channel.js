import consumer from "./consumer"

console.log("TranscriptionsChannel loaded")

export default function createTranscriptionSubscription(receivedCallback) {
  return consumer.subscriptions.create(
    { channel: "TranscriptionsChannel" }, // ✅ must match the Ruby channel class
    {
      connected() {
        console.log("Connected to TranscriptionsChannel")
      },
      disconnected() {
        console.log("Disconnected from TranscriptionsChannel")
      },
      received(data) {
        console.log("Broadcast received:", data)
        if (receivedCallback) receivedCallback(data)
      }
    }
  )
}
