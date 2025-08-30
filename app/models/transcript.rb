class Transcript < ApplicationRecord
  has_one_attached :audio
  validates :status, presence: true
end
