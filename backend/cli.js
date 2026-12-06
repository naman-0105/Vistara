import { openDatabase, seed } from "./db.js";

const db = openDatabase();

if (process.argv[2] === "seed") {
  console.log(seed(db));
} else {
  console.log("SQLite schema initialized.");
}

db.close();
