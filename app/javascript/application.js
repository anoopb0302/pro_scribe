console.log("🔵 This is the ESBuild-based application.js");

import { Turbo } from "@hotwired/turbo-rails";
// import { Application } from "@hotwired/stimulus";

// Initialize Turbo
Turbo.start();

// Initialize Stimulus
// const application = Application.start();

// Import all controllers from the controllers directory
import "./controllers";

// Load additional JS dependencies (Ensuring compatibility)
// eg.
// import "flowbite";import "./channels"
import createTranscriptionSubscription from "./channels/transcriptions_channel"
createTranscriptionSubscription((data) => {
  // console.log("Received callback data:", data)
})