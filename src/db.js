const { Sequelize } = require('sequelize');
const path = require('path');

const storage = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'dev.sqlite');

const sequelize = new Sequelize({
  dialect: 'sqlite',
  storage,
  logging: false,
});

module.exports = sequelize;
