Rails.application.routes.draw do
  mount ActionCable.server => '/cable'

  root "transcripts#new"
  resources :transcripts, only: [:new, :create, :show, :index]
end
