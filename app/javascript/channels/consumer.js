// Action Cable provides the framework to deal with WebSockets in Rails.
// You can generate new channels where WebSocket features live using the `bin/rails generate channel` command.

console.log("ActionCable consumer loaded")

// import { createConsumer } from "@rails/actioncable"

// export default createConsumer()


import { createConsumer } from "@rails/actioncable";

const consumer = createConsumer(); // Connects to the default /cable endpoint

export default consumer;