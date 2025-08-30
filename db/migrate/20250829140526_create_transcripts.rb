class CreateTranscripts < ActiveRecord::Migration[7.1]
  def change
    create_table :transcripts do |t|
      t.string :status
      t.text :transcript
      t.jsonb :structured_json

      t.timestamps
    end
  end
end
