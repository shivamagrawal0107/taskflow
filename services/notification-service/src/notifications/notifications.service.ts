import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Notification } from './entities/notification.entity';
import { PaginationNotificationsDto } from './dto/pagination-notifications.dto';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectRepository(Notification)
    private readonly notificationsRepository: Repository<Notification>,
  ) {}

  async createNotification(data: {
    assignedUserId: string;
    title: string;
    eventId: string;
  }): Promise<void> {
    const { assignedUserId, title, eventId } = data;
    const message = `Task '${title}' has been completed.`;

    try {
      const notification = this.notificationsRepository.create({
        userId: assignedUserId,
        message,
        eventId,
      });

      await this.notificationsRepository.save(notification);
      this.logger.log(`Created notification for user ${assignedUserId} with eventId ${eventId}`);
    } catch (error) {
      if (error.code === '23505') {
        // Unique constraint violation (PostgreSQL code) - event was already processed
        this.logger.warn(`Duplicate event detected. Event with ID ${eventId} was already processed. Ignoring.`);
        return;
      }
      this.logger.error(`Database error during notification creation: ${error.message}`);
      throw error;
    }
  }

  async findAllForUser(userId: string, paginationDto: PaginationNotificationsDto) {
    const { page = 1, limit = 10 } = paginationDto;
    const skip = (page - 1) * limit;

    const [notifications, total] = await this.notificationsRepository.findAndCount({
      where: { userId },
      order: { createdAt: 'DESC' },
      skip,
      take: limit,
    });

    const totalPages = Math.ceil(total / limit);

    return {
      data: notifications,
      page,
      limit,
      total,
      totalPages,
    };
  }
}
