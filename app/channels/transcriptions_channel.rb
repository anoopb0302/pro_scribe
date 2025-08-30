# app/channels/transcriptions_channel.rb
class TranscriptionsChannel < ApplicationCable::Channel
  def subscribed
    # Expect `session_id` param from JS

    puts "transcription channel subscribed"

    stream_from "scribe_results"
    
  end

  def unsubscribed
    # Any cleanup needed when channel is unsubscribed
  end
end
