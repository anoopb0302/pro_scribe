# app/controllers/transcripts_controller.rb
require 'net/http'
require 'uri'
require 'json'

class TranscriptsController < ApplicationController
  protect_from_forgery with: :exception

  def new
    @transcript = Transcript.new
  end

  # POST /transcripts
  # Accepts multipart/form-data audio => params[:audio]
  def create
    audio = params[:audio]
    @transcript = Transcript.new(status: 'processing')
    @transcript.audio.attach(audio) if audio.present?

    if @transcript.save
      # For MVP: return a mock response unless TRANSCRIBE_URL is configured.
      if ENV['TRANSCRIBE_URL'].present?
        service_response = forward_to_transcription_service(@transcript) # implement later
      else
        service_response = mock_response_for(@transcript)
      end

      if service_response
        @transcript.update(
          transcript: service_response['transcript'],
          structured_json: service_response['structured_json'],
          status: 'done'
        )

        render json: {
          id: @transcript.id,
          transcript: @transcript.transcript,
          structured_json: @transcript.structured_json
        }, status: :ok
      else
        @transcript.update(status: 'failed')
        render json: { error: 'transcription failed' }, status: :unprocessable_entity
      end
    else
      render json: { errors: @transcript.errors.full_messages }, status: :unprocessable_entity
    end
  end

  private

  def mock_response_for(_transcript)
    {
      'transcript' => 'Patient: I have blurry vision, more at night. Doctor: When did it start? Patient: About 6 months. Doctor: Lens looks cloudy — likely cataract. Right eye vision 6/36.',
      'structured_json' => {
        'od' => {
          'visual_acuity' => '6/36',
          'examination'   => 'cloudy lens',
          'diagnosis'     => 'cataract',
          'treatment'     => 'Refer for cataract evaluation'
        },
        'os' => {
          'visual_acuity' => '',
          'examination'   => '',
          'diagnosis'     => '',
          'treatment'     => ''
        },
        'general' => 'Advise cataract counseling; investigations: IOL master, B-scan if needed.'
      }
    }
  end

  # forward_to_transcription_service would accept the saved audio and forward it to a Python/Whisper endpoint.
end
