// Local reminders on this phone: workout days and the weekly dose. Nothing goes to a server.
// Reminder choices are per phone (so only the phone you pick rings); the schedules they use sync.
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

export async function allowReminders() {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const asked = await Notifications.requestPermissionsAsync();
  return asked.granted;
}

const split = (time) => time.split(':').map(Number);

// JavaScript weekdays are 0 = Sunday; notification triggers use 1 = Sunday.
function weekly(weekday, time) {
  const [hour, minute] = split(time);
  return { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday: weekday + 1, hour, minute,
    ...(Platform.OS === 'android' ? { channelId: 'reminders' } : {}) };
}

// Replaces every scheduled reminder with the current choices.
export async function scheduleReminders({ routine, doseSchedule, choices }) {
  await Notifications.cancelAllScheduledNotificationsAsync();
  if (!choices?.workout && !choices?.dose) return 0;
  if (!(await Notifications.getPermissionsAsync()).granted) return 0;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('reminders', { name: 'Reminders', importance: Notifications.AndroidImportance.HIGH });
  }
  let count = 0;
  if (choices.workout && routine) {
    for (const day of routine.days) {
      await Notifications.scheduleNotificationAsync({
        content: { title: routine.name, body: `${routine.exercises.length} exercises · about ${routine.minutes ?? '15'} minutes`, data: { open: 'workout' } },
        trigger: weekly(day, routine.time),
      });
      count++;
    }
  }
  if (choices.dose && doseSchedule) {
    await Notifications.scheduleNotificationAsync({
      content: { title: `${doseSchedule.medication} day`, body: 'Tap to log it when you take it.', data: { open: 'dose' } },
      trigger: weekly(doseSchedule.weekday, doseSchedule.time),
    });
    count++;
  }
  return count;
}

export function onReminderTap(handler) {
  const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
    handler(response.notification.request.content.data?.open);
  });
  return () => subscription.remove();
}
