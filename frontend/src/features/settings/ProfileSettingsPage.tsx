import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ImagePlus, Trash2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { useI18n } from '@/i18n';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Input, Select, Textarea } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import type { Audience, ProfileVisibility } from '@/lib/types';

const schema = z.object({
  display_name: z.string().min(1).max(60),
  bio: z.string().max(320).optional(),
  location: z.string().max(80).optional(),
  website: z.string().url().max(200).optional().or(z.literal('')),
  gender: z.string().optional(),
  gender_visibility: z.enum(['public', 'followers', 'private']),
  birthday: z.string().optional(),
  birthday_visibility: z.enum(['public', 'followers', 'private']),
  visibility: z.enum(['public', 'private']),
});

type FormValues = z.infer<typeof schema>;

export function ProfileSettingsPage() {
  const { t } = useI18n();
  const { user, setUser, refreshUser } = useAuth();
  const { push } = useToast();
  const avatarInput = useRef<HTMLInputElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState<'avatar' | 'cover' | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      display_name: user?.profile.display_name ?? '',
      bio: user?.profile.bio ?? '',
      location: user?.profile.location ?? '',
      website: user?.profile.website ?? '',
      gender: user?.profile.gender ?? '',
      gender_visibility: (user?.profile.gender_visibility ?? 'public') as Audience,
      birthday: user?.profile.birthday ?? '',
      birthday_visibility: (user?.profile.birthday_visibility ?? 'followers') as Audience,
      visibility: (user?.profile.visibility ?? 'public') as ProfileVisibility,
    },
  });

  useEffect(() => {
    if (!user) return;
    reset({
      display_name: user.profile.display_name,
      bio: user.profile.bio ?? '',
      location: user.profile.location ?? '',
      website: user.profile.website ?? '',
      gender: user.profile.gender ?? '',
      gender_visibility: user.profile.gender_visibility,
      birthday: user.profile.birthday ?? '',
      birthday_visibility: user.profile.birthday_visibility,
      visibility: user.profile.visibility,
    });
  }, [user, reset]);

  if (!user) return null;

  const onSubmit = async (values: FormValues) => {
    try {
      const updated = await api.me.updateProfile({
        display_name: values.display_name,
        bio: values.bio || null,
        location: values.location || null,
        website: values.website || null,
        gender: values.gender || null,
        gender_visibility: values.gender_visibility,
        birthday: values.birthday || null,
        birthday_visibility: values.birthday_visibility,
        visibility: values.visibility,
      });
      setUser(updated);
      push(t('settings.profileSaved'), 'success');
    } catch (error) {
      push(error instanceof ApiError ? error.message : t('common.error'), 'error');
    }
  };

  const upload = async (kind: 'avatar' | 'cover', file: File | undefined) => {
    if (!file) return;
    setUploading(kind);
    try {
      const updated = kind === 'avatar' ? await api.me.uploadAvatar(file) : await api.me.uploadCover(file);
      setUser(updated);
      push(t('settings.profileSaved'), 'success');
    } catch (error) {
      push(error instanceof ApiError ? error.message : t('common.error'), 'error');
    } finally {
      setUploading(null);
    }
  };

  const removeImage = async (kind: 'avatar' | 'cover') => {
    setUploading(kind);
    try {
      const updated = kind === 'avatar' ? await api.me.deleteAvatar() : await api.me.deleteCover();
      setUser(updated);
      await refreshUser();
    } catch (error) {
      push(error instanceof ApiError ? error.message : t('common.error'), 'error');
    } finally {
      setUploading(null);
    }
  };

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted">{t('settings.profileSubtitle')}</p>

      <section className="card p-5">
        <h2 className="text-sm font-semibold">{t('settings.avatar')}</h2>
        <div className="mt-3 flex flex-wrap items-center gap-4">
          <Avatar src={user.avatar_url} name={user.display_name} size="lg" />
          <div className="space-y-2">
            <input
              ref={avatarInput}
              type="file"
              aria-hidden="true"
              accept="image/jpeg,image/png,image/gif,image/webp"
              className="hidden"
              onChange={(event) => upload('avatar', event.target.files?.[0])}
            />
            <Button
              size="sm"
              variant="secondary"
              loading={uploading === 'avatar'}
              onClick={() => avatarInput.current?.click()}
            >
              <ImagePlus className="h-3.5 w-3.5" />
              {t('settings.uploadPhoto')}
            </Button>
            {user.avatar_url ? (
              <Button size="sm" variant="ghost" onClick={() => removeImage('avatar')}>
                <Trash2 className="h-3.5 w-3.5" />
                {t('settings.removePhoto')}
              </Button>
            ) : null}
            <p className="text-xs text-muted">{t('settings.avatarHint')}</p>
          </div>
        </div>

        <div className="mt-6">
          <h2 className="text-sm font-semibold">{t('settings.cover')}</h2>
          <div
            className="mt-2 h-32 w-full overflow-hidden rounded-xl border bg-surface-2"
            style={
              user.profile.cover
                ? {
                    backgroundImage: `url(${user.profile.cover.url}), var(--gradient)`,
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                  }
                : undefined
            }
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input
              ref={coverInput}
              type="file"
              aria-hidden="true"
              accept="image/jpeg,image/png,image/gif,image/webp"
              className="hidden"
              onChange={(event) => upload('cover', event.target.files?.[0])}
            />
            <Button
              size="sm"
              variant="secondary"
              loading={uploading === 'cover'}
              onClick={() => coverInput.current?.click()}
            >
              <ImagePlus className="h-3.5 w-3.5" />
              {t('settings.uploadPhoto')}
            </Button>
            {user.profile.cover ? (
              <Button size="sm" variant="ghost" onClick={() => removeImage('cover')}>
                <Trash2 className="h-3.5 w-3.5" />
                {t('settings.removePhoto')}
              </Button>
            ) : null}
            <span className="text-xs text-muted">{t('settings.coverHint')}</span>
          </div>
        </div>
      </section>

      <form className="card space-y-4 p-5" onSubmit={handleSubmit(onSubmit)} noValidate>
        <h2 className="text-sm font-semibold">{t('settings.profile')}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label={t('settings.displayName')} error={errors.display_name?.message} {...register('display_name')} />
          <Input label={t('settings.location')} error={errors.location?.message} {...register('location')} />
        </div>
        <Textarea
          label={t('settings.bio')}
          hint={t('settings.bioHint')}
          error={errors.bio?.message}
          {...register('bio')}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label={t('settings.website')}
            placeholder="https://"
            error={errors.website?.message}
            {...register('website')}
          />
          <Input label={t('settings.birthday')} type="date" error={errors.birthday?.message} {...register('birthday')} />
          <Select
            label={t('settings.gender')}
            options={[
              { value: '', label: t('settings.genderUnset') },
              { value: 'female', label: t('settings.genderFemale') },
              { value: 'male', label: t('settings.genderMale') },
              { value: 'other', label: t('settings.genderOther') },
            ]}
            {...register('gender')}
          />
          <Select
            label={t('settings.genderVisibility')}
            options={[
              { value: 'public', label: t('settings.audiencePublic') },
              { value: 'followers', label: t('settings.audienceFollowers') },
              { value: 'private', label: t('settings.audiencePrivate') },
            ]}
            {...register('gender_visibility')}
          />
          <Select
            label={t('settings.birthdayVisibility')}
            options={[
              { value: 'public', label: t('settings.audiencePublic') },
              { value: 'followers', label: t('settings.audienceFollowers') },
              { value: 'private', label: t('settings.audiencePrivate') },
            ]}
            {...register('birthday_visibility')}
          />
          <Select
            label={t('settings.visibility')}
            options={[
              { value: 'public', label: t('settings.visibilityPublic') },
              { value: 'private', label: t('settings.visibilityPrivate') },
            ]}
            {...register('visibility')}
          />
        </div>
        <div className="flex justify-end">
          <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
            {isSubmitting ? t('common.saving') : t('common.save')}
          </Button>
        </div>
      </form>
    </div>
  );
}
