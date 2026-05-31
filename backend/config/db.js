import mongoose from 'mongoose'
import { seedDatabase } from './seed.js'

let mongoServer;

const connectDB = async () => {
  try {
    let dbUrl = process.env.MONGODB_URI || 'mongodb://localhost:27017/b2b_wholesale'
    let isInMemory = false

    // If no external MONGODB_URI is provided and it's pointing to localhost, 
    // let's try connecting to it. If it fails, fall back to MongoMemoryServer.
    if (dbUrl.includes('localhost') || dbUrl.includes('127.0.0.1')) {
      try {
        console.log(`Attempting connection to local MongoDB at: ${dbUrl}...`)
        const conn = await mongoose.connect(dbUrl, {
          serverSelectionTimeoutMS: 2000 // 2 seconds timeout to fail fast
        })
        console.log(`MongoDB Connected (Local): ${conn.connection.host}`)
        await seedDatabase()
        return
      } catch (localErr) {
        console.log(`Local MongoDB connection failed: ${localErr.message}`)
        console.log(`Falling back to dynamic In-Memory MongoDB Server...`)
        isInMemory = true
      }
    }

    if (isInMemory || !dbUrl) {
      // Lazy load mongodb-memory-server to avoid loading in production if not needed
      const { MongoMemoryServer } = await import('mongodb-memory-server')
      mongoServer = await MongoMemoryServer.create({
        instance: {
          dbName: 'b2b_wholesale'
        }
      })
      dbUrl = mongoServer.getUri()
      console.log(`Started In-Memory MongoDB Server at: ${dbUrl}`)
    }

    const conn = await mongoose.connect(dbUrl)
    console.log(`MongoDB Connected (${isInMemory ? 'In-Memory' : 'Cloud'}): ${conn.connection.host}`)
    
    // Seed initial data
    await seedDatabase()
  } catch (error) {
    console.error(`MongoDB connection/seeding failed: ${error.message}`)
    process.exit(1)
  }
}

export default connectDB
