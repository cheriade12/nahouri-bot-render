'use strict';
// La démo est désormais le robot en simulation.
const { menu } = require('./robot');
const open = async (ctx) => {
  if (ctx.callbackQuery) await ctx.answerCbQuery().catch(() => {});
  return menu(ctx);
};
module.exports = {
  demoCommand: open, handleDemoStart: open, handleDemoTrade: open, handleDemoStats: open,
  handleDemoExample: open, handleDemoStop: open, handleDemoRestart: open,
};