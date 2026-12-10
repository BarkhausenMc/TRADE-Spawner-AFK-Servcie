import { getSplit, getHoursPerDay } from "./db.js";

let client = null;

export function setClient(instance) {
  client = instance;
}

export function getClient() {
  return client;
}

export const TEAM_ROLE_IDS = [process.env.TRADE_LEADER_ROLE_ID, process.env.SPAWNER_AFK_ROLE_ID].filter(Boolean);

export function isTeamMember(member) {
  if (!member || !member.roles) return false;
  return member.roles.cache.some((role) => TEAM_ROLE_IDS.includes(role.id));
}

export function formatMoney(value) {
  return `${Math.round(value).toLocaleString("de-DE")} $`;
}

export function getEconomyConfig() {
  return { split: getSplit(), hoursPerDay: getHoursPerDay() };
}

export function calculateEarnings(revenuePerHour, split = getSplit(), hoursPerDay = getHoursPerDay()) {
  const customerHour = (revenuePerHour * split.customer) / 100;
  const teamHour = (revenuePerHour * split.team) / 100;
  return {
    revenueHour: revenuePerHour,
    revenueDay: revenuePerHour * hoursPerDay,
    customerHour,
    teamHour,
    customerDay: customerHour * hoursPerDay,
    teamDay: teamHour * hoursPerDay
  };
}
