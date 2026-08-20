# TaskFlow Live Coding Assessment - Interview Guide

This guide compiles structural explanations, design logic, architectural trade-offs, and 30 likely interviewer questions with direct, conversational answers.

---

## 1. Core Architectural & Implementation Overview

### Microservices Communication
- **Synchronous RPC (`user.verify`)**: Before creating a task or reassigning a task, the Task Service dispatches a message over RabbitMQ to the User Service using request/response. The handler in the User Service performs a check against the local database and returns `{ exists: true, user: { id, role } }` or `{ exists: false }`.
- **Asynchronous Events (`task.completed`)**: When a task's status transitions to `DONE`, the Task Service publishes a `task.completed` event to RabbitMQ. The Notification Service consumes this event out-of-band, logs it, and creates a notification record.

### Security & Session Management
- **Stateless Authorization**: JWT access tokens are short-lived (15 minutes) and validated locally in each service's `JwtAuthGuard` using the shared secret. Services do not hit the User Service database for authorization, making the process highly performant.
- **Refresh Token Rotation (RTR)**: Refresh tokens are long-lived (7 days) and stored in hashed form (`bcrypt`) inside the User database. When refreshing a token, we:
  1. Verify the signature.
  2. Compare it against the stored hash.
  3. Generate a *new* access token and a *new* rotated refresh token.
  4. Hash and replace the stored refresh token hash.
  5. If the incoming token signature is valid but its hash does not match, we flag it as a reuse attack, revoke the session (clearing the stored hash), and reject the request with `403 Forbidden`.

### Local Transactions & Non-Distributed Atomicity
- In Task Service creation, we perform the RabbitMQ user verification *first* (Verify First), and only open the PostgreSQL transaction (`this.dataSource.transaction`) to perform the write *second* (Save Second).
- **Critical Microservices Rule**: A PostgreSQL local transaction cannot rollback a RabbitMQ event once published, nor can a RabbitMQ failure rollback a committed PostgreSQL write. They are separate resources.
  - To prevent holding database connections open during network operations, we do NOT perform RPC calls inside the transaction.
  - For status changes, we update the database inside the local transaction, and only publish the RabbitMQ event *after* the transaction commits successfully.

---

## 2. Idempotency & Failure Scenario Recovery

### RabbitMQ Consumer Reliability & Idempotency
- **Manual Acknowledgment**: The Notification Service listener is configured with `noAck: false`. We manually trigger `channel.ack(msg)` only after the database write succeeds. If the service crashes midway, the message remains in RabbitMQ and is redelivered.
- **Unique Event ID Tracking**: To avoid creating duplicate notifications on redeliveries, we generate a unique `eventId` in the Task Service (e.g. `task_id` + `timestamp`) and store it in a unique column in the `notifications` table. If a duplicate message is received, PostgreSQL throws a unique constraint error (`23505`). The service catches this error, logs a warning, and silently returns (acknowledging the message to RabbitMQ) to discard the duplicate safely.
- **Poison Message Handling**: If a malformed message fails schema checks, we log it and immediately `ack` it to discard it, or `nack` with `requeue: false`. This prevents RabbitMQ from redelivering the bad message endlessly (poison loop).

---

## 3. Production Enhancements (Scalability & Resilience)

1. **Transactional Outbox Pattern**: In Task Service, instead of publishing the RabbitMQ event directly in JS after a database write, we save both the Task record and an "Outbox Event" record inside the same atomic PostgreSQL transaction. A separate publisher process polls the outbox table, publishes events to RabbitMQ, and marks them as sent. This guarantees **At-Least-Once Delivery** even if the message broker is temporarily offline.
2. **Dead Letter Exchanges (DLX)**: Instead of discarding poison messages, route them to a Dead Letter Queue (DLQ). This lets operators inspect and reprocess failed messages without losing data.
3. **Grace Periods for RTR**: To handle network glitches or concurrent requests on mobile apps, allow rotated refresh tokens to remain valid for a short grace window (e.g., 5 seconds) before invalidating them.
4. **Token Revocation (Blacklisting/Redis)**: Use a Redis cache to keep track of logged-out or blacklisted access tokens until their natural expiry time.
5. **Connection Pooling**: Use PgBouncer in front of PostgreSQL to handle high-concurrency database connection spikes.

---

## 4. 30 Likely Interviewer Questions & Answers

### Microservices & Architecture
#### 1. Why didn't you create a foreign key between `tasks.assignedUserId` and the `users.id` table?
> "In a microservices architecture, services must be completely decoupled and own their database. If we created a cross-service foreign key, it would mean our PostgreSQL databases are physically linked, violating the 'Database-per-Service' pattern. We manage relationship validation at the application level via RabbitMQ RPC calls instead."

#### 2. Why did you use RabbitMQ instead of simple HTTP/REST calls between services?
> "RabbitMQ handles spikes in traffic gracefully by queuing requests, whereas REST HTTP calls would fail immediately if the target service is overloaded. It also decouples the services—for example, if the Notification Service is temporarily down, RabbitMQ will queue the `task.completed` events, and the notifications will process automatically once the service comes back online."

#### 3. What is the difference between an event and an RPC command in your system?
> "We use **RPC commands** (`user.verify`) for synchronous queries where the Task Service cannot proceed without an immediate answer (checking user existence). We use **events** (`task.completed`) for asynchronous, fire-and-forget actions where the Task Service doesn't care when or how downstream systems (like Notification Service) process the result."

#### 4. How does your system scale if the volume of task status updates increases tenfold?
> "Since the Notification Service consumes events asynchronously, we can scale it horizontally by running multiple consumer containers. RabbitMQ will automatically distribute the event load across the consumer instances using round-robin distribution."

#### 5. Why did you choose a logical monorepo structure with independent applications?
> "It gives us the best of both worlds. We keep all code in a single repository for easy code navigation and local development during live testing, but keeping the services as separate NestJS applications ensures they don't share memory, run separate processes, and maintain clean database boundaries."

### Database & TypeORM
#### 6. Why did you disable `synchronize: true` in your TypeORM configuration?
> "`synchronize: true` automatically modifies the database schema based on entities. In production, this can cause catastrophic data loss by dropping columns or tables during deployment. Using TypeORM migrations gives us absolute control, auditable SQL schemas in Git, and safe, reproducible database updates."

#### 7. Why do you use transactions for local writes, and how do they work in NestJS?
> "We use `dataSource.transaction` to ensure atomic operations. For example, during status updates, we load the task, change its status, and save it. Wrapping this in a transaction ensures that if the database write fails, the task state doesn't end up half-saved. In NestJS, we pass the transaction's entity manager down to perform all database operations under the same database transaction lock."

#### 8. How did you structure your migrations, and how do you run them in production?
> "We generated migrations using the TypeORM CLI, which compares our entities against the current database schema and creates TypeScript migration files. In production, we compile the TypeScript files to JS and run `typeorm migration:run` as a pre-start lifecycle step before launching our application containers."

#### 9. What is PostgreSQL error code `23505`, and how do you handle it?
> "`23505` is the code for a unique constraint violation. We catch it specifically when saving notifications. If we attempt to insert a notification with an `eventId` that already exists, it means the event is a duplicate. We catch the exception, log a warning, and return successfully so the queue acknowledges the duplicate and discards it."

#### 10. Why did you choose UUIDs for primary keys instead of auto-incrementing integers?
> "Auto-incrementing integers leak business metrics (like the number of tasks created) and are vulnerable to enumeration attacks. UUIDs are globally unique, meaning we can safely generate them in the application layer without querying the database first, and they prevent ID clashes across database migrations or service integrations."

### Authentication & Authorization (Security)
#### 11. How does `JwtAuthGuard` validate tokens without calling the User Service?
> "It uses stateless JWT verification. When the User Service signs the token, it encrypts the user payload (ID, email, role) with a secret. The Task and Notification services have access to the same shared secret, allowing them to verify the token signature and extract the user's role locally. This eliminates database lookups and network calls on every request."

#### 12. Explain Refresh Token Rotation (RTR) and why you implemented it.
> "Refresh tokens are long-lived and represent a high-value target. If a hacker steals a refresh token, they could maintain an active session indefinitely. With RTR, every time a client requests a new access token, we invalidate the old refresh token, generate a new one, and hash it in the database. If a stolen refresh token is reused, our database detects the mismatch, revokes the user's entire session, and forces a re-login, preventing unauthorized access."

#### 13. Why do you hash refresh tokens in the database instead of storing them as plain text?
> "If an attacker compromises our database, plain-text refresh tokens would allow them to hijack every active user session in the system. Hashing them using `bcrypt` ensures that even if our database tables are leaked, the tokens are computationally impossible to decrypt."

#### 14. What is the role of `RolesGuard` and why must it run after `JwtAuthGuard`?
> "`RolesGuard` implements Role-Based Access Control. It reads the allowed roles metadata from the handler using NestJS's `Reflector` and compares them against the current user's role. It must run after `JwtAuthGuard` because it needs the authenticated user object (`request.user`) that `JwtAuthGuard` attaches to the request."

#### 15. How do you handle JWT secret leakage in production?
> "We never commit secrets to Git. We load them using the NestJS `ConfigService` from system environment variables. In production, these secrets would be injected securely via a secrets manager (like GCP Secret Manager or AWS Secrets Manager) and rotated regularly."

### Error Handling & Reliability
#### 16. What is the purpose of your custom global `HttpExceptionFilter`?
> "It ensures that our clients always receive a standardized error structure (including `statusCode`, `message`, `error`, and `timestamp`). It also intercepts validation pipes error arrays and formats them into a single clean string, and prevents sensitive internal database errors (like database connection issues) from leaking to the frontend."

#### 17. How do you prevent a service from crashing if it receives a malformed RabbitMQ message?
> "We wrap event consumption inside a Try-Catch block. If the message payload is malformed, we catch the parsing error, log it, and acknowledge the message with `channel.ack()` to remove it from the queue. This prevents the message from being repeatedly re-delivered and crashing the service in an infinite loop."

#### 18. What happens if the User Service goes offline? How does the Task Service behave?
> "If the User Service is down, our RabbitMQ RPC call `user.verify` will time out (enforced by our RxJS `timeout` operator). The Task Service catches the timeout error and returns an HTTP `503 Service Unavailable` error to the client, preventing orphan tasks from being created."

#### 19. Why did you choose a 4-second timeout for the RabbitMQ RPC call?
> "A 4-second timeout is a balance. It is long enough to accommodate temporary network spikes, but short enough to prevent the client's HTTP request from hanging indefinitely and consuming server threads under load."

#### 20. What is a poison pill message, and how did you prevent it?
> "A poison pill is a message that cannot be processed due to bad formatting. If the consumer crashes and requeues it, it will be immediately redelivered, crashing it again. We prevent this by setting `requeue: false` in our `nack` method, ensuring failed messages are discarded or routed elsewhere instead of being requeued."

### Message Broking & Integration
#### 21. How do you configure manual acknowledgments in NestJS microservices?
> "We set `noAck: false` in the microservice options in `main.ts`. In our controller handlers, we inject `@Ctx() context: RmqContext` and call `channel.ack(originalMsg)` after successfully writing the data to the database."

#### 22. Why shouldn't you make a RabbitMQ RPC call inside a database transaction?
> "Because network calls are unpredictable. If the User Service responds slowly, our database transaction remains open, holding write locks on PostgreSQL. This blocks other requests and quickly exhausts our database connection pool, taking down the Task Service."

#### 23. What is the Transactional Outbox Pattern, and when would you use it?
> "It is a pattern to guarantee event delivery. Instead of writing to the DB and then emitting a RabbitMQ event in JS, we save the event payload to an `outbox` table in the database *inside* the same transaction as the task write. A background worker polls this table and publishes the messages. This guarantees that we never commit a database change without publishing the corresponding event, even if RabbitMQ goes down."

#### 24. What is the difference between at-least-once and exactly-once message delivery?
> "At-least-once means RabbitMQ guarantees a message is delivered at least once, but it might be delivered multiple times due to retries. Exactly-once is the ideal but practically impossible to guarantee in distributed systems without performance degradation. We achieve exactly-once *processing* by making our consumer idempotent using a unique database constraint on the `eventId`."

#### 25. Why did you use NestJS hybrid applications?
> "It allows us to run both an HTTP REST server and a RabbitMQ consumer inside the same NodeJS process. This is perfect for the User Service and Notification Service, as they need to serve REST APIs to clients while simultaneously listening for RabbitMQ messages, reducing deployment and hosting costs."

### Testing & Verification
#### 26. Why do your unit tests mock the database and RabbitMQ?
> "Unit tests should only test the business logic of a single class in isolation. If we required a running PostgreSQL or RabbitMQ container for unit tests, the tests would be slow, brittle, and depend on external state. We mock these dependencies to run tests instantly in memory."

#### 27. How did you verify the RolesGuard behavior in unit tests?
> "We mocked the NestJS `Reflector` to return specific role metadata (e.g. `['ADMIN']`) and mocked the execution context to simulate requests from users with different roles (e.g. `ADMIN` and `MEMBER`). We then asserted that the guard returns `true` for matching roles and throws a `ForbiddenException` for mismatched roles."

#### 28. What does `firstValueFrom` do in your TasksService?
> "NestJS's `ClientProxy` returns RxJS Observables. Since our service methods are async/await promises, we use `firstValueFrom` to subscribe to the observable, wait for the first emitted value (the RPC response), convert it to a Promise, and automatically unsubscribe."

#### 29. How do you test error flows in your controllers?
> "We write unit tests where we configure our mocked services to throw specific errors (e.g. `NotFoundException` or `ConflictException`) and verify that the controllers propagate these exceptions correctly to the global filter, which will then format the HTTP response."

#### 30. How would you run integration tests in this repository?
> "We would write E2E tests using Jest and Supertest. Unlike unit tests, we would spin up our Docker containers (PostgreSQL and RabbitMQ), apply migrations, start the NestJS applications, make real HTTP requests to the endpoints, and assert that database records are created and events are successfully consumed."
