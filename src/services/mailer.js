const { OutboundEmail } = require('../models');

async function sendReply(to, orderNumber, template, body) {
  await OutboundEmail.create({ to, order_number: orderNumber, template, body });
}

module.exports = { sendReply };
