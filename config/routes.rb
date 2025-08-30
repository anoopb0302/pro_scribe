Rails.application.routes.draw do
  root "transcripts#new"
  resources :transcripts, only: [:new, :create, :show, :index]
end
