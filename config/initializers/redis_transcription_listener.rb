# config/initializers/redis_transcription_listener.rb
Thread.new do
  begin
    Rails.logger.info "🚀 Starting RedisTranscriptionListener thread..."
    RedisTranscriptionListener.start
  rescue => e
    Rails.logger.error "RedisTranscriptionListener crashed: #{e.message}"
    Rails.logger.error e.backtrace.join("\n")
    retry
  end
end
