import Database from 'better-sqlite3';
import {paths} from '../config.js';

export class ReadonlyDatabase {
  readonly db: Database.Database;
  constructor(file = paths.database) {
    this.db = new Database(file, {readonly:true,fileMustExist:true});
    this.db.pragma('query_only = ON');
  }
  close(): void { this.db.close(); }
}
