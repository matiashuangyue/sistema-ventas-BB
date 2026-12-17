require("dotenv").config();

const env = {
  port: Number(process.env.PORT) || 8080,
  databaseUrl: process.env.DATABASE_URL,
  invitationCode: process.env.INVITATION_CODE?.trim(),
  jwtSecret: process.env.JWT_SECRET?.trim(),
  backupSecret: process.env.BACKUP_SECRET?.trim(),
};

module.exports = env;
