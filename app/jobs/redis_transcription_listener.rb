# # app/jobs/redis_transcription_listener.rb
# require 'redis'

# class RedisTranscriptionListener
#   REDIS_URL = ENV.fetch('REDIS_URL', 'redis://localhost:6379/0')

#   def self.start
#     redis = Redis.new(url: REDIS_URL)
#     redis.subscribe('scribe_results') do |on|
#       on.message do |channel, msg|
#         data = JSON.parse(msg) rescue nil
#         next unless data && data.dig('meta', 'session_id')

#         session_id = data['meta']['session_id']

#         # Broadcast via ActionCable to a session-specific stream
#         ActionCable.server.broadcast(
#           "scribe_results",
#           transcript: data['note']['subjective'] || data['note']['assessment'] || data['note']['plan'],
#           seq: data['meta']['chunk_index'],
#           final: data['meta']['final'] || false
#         )
#       end
#     end
#   end
# end
