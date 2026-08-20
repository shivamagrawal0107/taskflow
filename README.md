# TaskFlow Monorepo

TaskFlow is a realistic, production-reasonable, microservices-based backend system built using **Node.js, NestJS, TypeScript, PostgreSQL, TypeORM, and RabbitMQ**. It implements asynchronous event-driven notifications, synchronous RPC-based user verification, refresh token rotation, and Role-Based Access Control (RBAC).

---

## 1. System Architecture

```mermaid
graph TD
    Client[Client / Swagger] -->|REST API / JWT| TS[Task Service]
    Client -->|REST API / JWT| US[User Service]
    Client -->|REST API / JWT| NS[Notification Service]
    
    TS -->|RabbitMQ RPC: user.verify| US
    TS -->|RabbitMQ Pub: task.completed| NS
    
    US -->|TypeORM| DB_User[(PostgreSQL: user_db)]
    TS -->|TypeORM| DB_Task[(PostgreSQL: task_db)]
    NS -->|TypeORM| DB_Notification[(PostgreSQL: notification_db)]
```

### Flow Descriptions
1. **User Verification (Synchronous RPC)**: Before creating a task or reassigning a task, the **Task Service** dispatches a `user.verify` request over RabbitMQ to the **User Service** to verify that the `assignedUserId` exists and retrieve their role.
2. **Task Completion Event (Asynchronous Pub/Sub)**: When a task status transitions to `DONE` inside the **Task Service**, it publishes a `task.completed` event to RabbitMQ. The **Notification Service** consumes this event out-of-band to persist notification records.
3. **Database Isolation**: Each service owns its respective PostgreSQL database (`user_db`, `task_db`, `notification_db`).

---

## 2. Technical Decisions & Architectural Rationale

### Why Microservices?
Microservices isolate business domains, allowing services to scale independently, run different technologies, and prevent a single codebase failure from taking down the entire system. In TaskFlow:
- **User Service** manages identities and sessions.
- **Task Service** manages work-items.
- **Notification Service** handles alert logging.

### Why RabbitMQ?
RabbitMQ acts as a message broker allowing services to communicate asynchronously (event-driven) and synchronously (RPC). Using a broker decouples services, ensures request queuing during high load, and provides retry/acknowledgement mechanisms.

### Why Request/Response (RPC) for User Verification?
Creating a task requires confirming the existence of a valid user. We use RabbitMQ Request/Response (`user.verify`) rather than a direct REST HTTP call. This leverages the messaging broker as a single backbone network, avoiding HTTP endpoint discoverability overhead in local development and leveraging RabbitMQ's automatic request queuing.

### Why Event-Driven (Pub/Sub) for Notifications?
Sending notifications or logging alert logs is a non-blocking background process. The client does not need to wait for a database write in the Notification Service to confirm a task status change. Using a fire-and-forget event (`task.completed`) decouples the Task Service from downstream notifications, improving response times.

### Why Separate Databases and No Cross-Service Foreign Keys?
Direct database sharing or cross-database foreign keys violate microservice boundary isolation. If the Task Service queries the User database directly, any changes to the User table schema would break the Task Service (tight schema coupling). Furthermore, database replication or scaling would require coordinating both services.
Instead, we reference users by UUID and use RabbitMQ RPC to verify identities at runtime. The logical foreign keys are managed at the application level.

### Why TypeORM Transactions?
We use `manager.transaction` to ensure atomic local database operations. For example, during task reassignment, we verify the user exists via RabbitMQ first, and only execute the database transaction for local writes afterward. This ensures that network calls do not block database connections and prevent half-updated task state leaks.

---

## 3. Database Design

### User Service (`user_db`)
- **Table**: `users`
  - `id`: `UUID` (Primary Key, auto-generated)
  - `name`: `VARCHAR(255)`
  - `email`: `VARCHAR(255)` (Unique index)
  - `passwordHash`: `VARCHAR(255)`
  - `role`: `users_role_enum` (`ADMIN` | `MEMBER`)
  - `refreshTokenHash`: `VARCHAR(255)` (Nullable, hashed rotated refresh tokens)
  - `createdAt` / `updatedAt`: `TIMESTAMPTZ`

### Task Service (`task_db`)
- **Table**: `tasks`
  - `id`: `UUID` (Primary Key, auto-generated)
  - `title`: `VARCHAR(255)`
  - `description`: `TEXT` (Nullable)
  - `status`: `tasks_status_enum` (`TODO` | `IN_PROGRESS` | `DONE`)
  - `assignedUserId`: `UUID` (Logical reference to user in User Service)
  - `createdAt` / `updatedAt`: `TIMESTAMPTZ`

### Notification Service (`notification_db`)
- **Table**: `notifications`
  - `id`: `UUID` (Primary Key, auto-generated)
  - `userId`: `UUID` (Logical reference to user in User Service)
  - `message`: `TEXT` ("Task '<title>' has been completed.")
  - `isRead`: `BOOLEAN` (Default `false`)
  - `eventId`: `VARCHAR(255)` (Unique index, used to enforce event consumption idempotency)
  - `createdAt`: `TIMESTAMPTZ`

---

## 4. Environment Variables

The project contains a root `.env.example` file. To run locally, copy it to a `.env` file in each respective service directory:
- `services/user-service/.env`
- `services/task-service/.env`
- `services/notification-service/.env`

Key configurations:
- `DATABASE_PORT=5433` (Docker Postgres runs on port 5433 to avoid conflict with standard host Postgres on 5432)
- `RABBITMQ_URL=amqp://guest:guest@localhost:5672`
- `JWT_ACCESS_SECRET=super_secret_access_key_12345`
- `JWT_ACCESS_EXPIRES_IN=15m`
- `JWT_REFRESH_SECRET=super_secret_refresh_key_67890`
- `JWT_REFRESH_EXPIRES_IN=7d`

---

## 5. Getting Started & Setup

### Prerequisites
- Node.js LTS (v18+)
- Docker and Docker Compose

### Step 1: Start Docker Infrastructure
Launch the PostgreSQL databases and RabbitMQ broker:
```bash
docker-compose up -d
```
This spins up:
- PostgreSQL on host port **`5433`**
- RabbitMQ on host port **`5672`**
- RabbitMQ Management Console on host port **`15672`** (Username/Password: `guest`/`guest`)

### Step 2: Install Dependencies
Run from the root directory to install all npm packages across the workspaces:
```bash
npm run install:all
```

### Step 3: Run Database Migrations
TypeORM migrations must be run sequentially in each service folder to build tables in the respective databases:
```bash
# Run User Service migrations
npm run migration:run --prefix services/user-service

# Run Task Service migrations
npm run migration:run --prefix services/task-service

# Run Notification Service migrations
npm run migration:run --prefix services/notification-service
```

### Step 4: Launch Microservices
Start each service in a separate terminal window or tab:
```bash
# Start User Service (REST port 3001)
npm run start:user

# Start Task Service (REST port 3002)
npm run start:task

# Start Notification Service (REST port 3003)
npm run start:notification
```

---

## 6. Swagger API Documentation URLs

Each service hosts its own interactive OpenAPI/Swagger user interface. Open these URLs in your web browser:
- **User Service Documentation**: [http://localhost:3001/api](http://localhost:3001/api)
- **Task Service Documentation**: [http://localhost:3002/api](http://localhost:3002/api)
- **Notification Service Documentation**: [http://localhost:3003/api](http://localhost:3003/api)

---

## 7. Authentication Flow & Roles (RBAC)

1. **Registration**: Perform `POST /users/register` to register users with the `ADMIN` or `MEMBER` role.
2. **Login**: Authenticate via `POST /users/login` to obtain an `accessToken` (15-minute lifespan) and a `refreshToken` (7-day lifespan).
3. **Guard Protocol**: Pass the access token in HTTP request headers as: `Authorization: Bearer <accessToken>`.
4. **Token Refresh Rotation**: When the access token expires, request a new session via `POST /users/refresh` by passing the `refreshToken`. The server validates the signature, hashes it, compares it against the database, invalidates the old token, and issues a *new* access token along with a *new* rotated refresh token.
5. **RBAC Guarding**: Admins (`ADMIN`) can reassign (`PATCH /tasks/:id/assign`) and delete (`DELETE /tasks/:id`) tasks. Standard members (`MEMBER`) attempting these actions will receive an HTTP `403 Forbidden` response.

---

## 8. Testing Instructions

Unit tests mock external dependencies, databases, and message brokers using Jest.
To run the test suites:
```bash
# Run User Service tests (includes AuthService)
npm run test --prefix services/user-service

# Run Task Service tests (includes TasksService & RolesGuard)
npm run test --prefix services/task-service
```
