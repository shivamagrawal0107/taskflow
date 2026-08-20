import { Controller, Get, Query, UseGuards, Logger } from '@nestjs/common';
import { EventPattern, Payload, Ctx, RmqContext } from '@nestjs/microservices';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { NotificationsService } from './notifications.service';
import { PaginationNotificationsDto } from './dto/pagination-notifications.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { GetUser } from '../auth/decorators/get-user.decorator';

@ApiTags('notifications')
@Controller('notifications')
export class NotificationsController {
  private readonly logger = new Logger(NotificationsController.name);

  constructor(private readonly notificationsService: NotificationsService) {}

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get()
  @ApiOperation({ summary: 'List all notifications for the authenticated user' })
  @ApiResponse({ status: 200, description: 'Returns paginated list of user notifications' })
  @ApiResponse({ status: 401, description: 'Unauthorized access token' })
  async findAll(
    @Query() paginationDto: PaginationNotificationsDto,
    @GetUser('userId') userId: string,
  ) {
    return this.notificationsService.findAllForUser(userId, paginationDto);
  }

  @EventPattern('task.completed')
  async handleTaskCompleted(
    @Payload() data: { taskId: string; assignedUserId: string; title: string; completedBy: string; eventId: string },
    @Ctx() context: RmqContext,
  ) {
    this.logger.log(`Received task.completed event for taskId: ${data?.taskId}`);
    
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();

    try {
      if (!data || !data.assignedUserId || !data.title || !data.eventId) {
        this.logger.error('Received malformed task.completed message. Acknowledging and discarding to avoid loop.');
        channel.ack(originalMsg);
        return;
      }

      await this.notificationsService.createNotification({
        assignedUserId: data.assignedUserId,
        title: data.title,
        eventId: data.eventId,
      });

      // Manually acknowledge successful consumption
      channel.ack(originalMsg);
    } catch (error) {
      this.logger.error(`Error processing task.completed event: ${error.message}`);
      // Nack the message without requeueing to prevent poison message crash-loops
      channel.nack(originalMsg, false, false);
    }
  }
}
