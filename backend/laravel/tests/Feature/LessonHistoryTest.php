<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class LessonHistoryTest extends TestCase
{
    use RefreshDatabase;

    public function test_lesson_history_requires_an_account(): void
    {
        $this->getJson('/api/lessons')->assertUnauthorized();
        $this->postJson('/api/lessons')->assertUnauthorized();
        $this->deleteJson('/api/lessons/1')->assertUnauthorized();
        $this->deleteJson('/api/lessons')->assertUnauthorized();
    }

    public function test_starting_a_lesson_records_it_for_the_signed_in_user(): void
    {
        $user = User::factory()->create();
        $otherUser = User::factory()->create();

        $this->actingAs($user, 'web')->postJson('/api/lessons', [
            'user_id' => $otherUser->id,
        ])->assertNoContent();

        $this->assertSame(1, $user->lessons()->count());
        $this->assertSame(0, $otherUser->lessons()->count());
    }

    public function test_a_learner_sees_only_their_own_lessons_in_pages_of_five(): void
    {
        $user = User::factory()->create();
        $ids = [];
        for ($index = 0; $index < 6; $index++) {
            $ids[] = $user->lessons()->create()->id;
        }
        User::factory()->create()->lessons()->create();

        $this->actingAs($user, 'web')->getJson('/api/lessons')
            ->assertOk()
            ->assertJsonPath('data.*.id', array_slice(array_reverse($ids), 0, 5))
            ->assertJsonPath('current_page', 1)
            ->assertJsonPath('last_page', 2);

        $this->getJson('/api/lessons?page=2')
            ->assertOk()
            ->assertJsonPath('data.*.id', [$ids[0]]);
    }

    public function test_single_and_bulk_deletion_are_scoped_to_the_signed_in_user(): void
    {
        $user = User::factory()->create();
        $first = $user->lessons()->create();
        $user->lessons()->create();
        $otherLesson = User::factory()->create()->lessons()->create();

        $this->actingAs($user, 'web')->deleteJson("/api/lessons/{$otherLesson->id}")->assertNoContent();
        $this->deleteJson("/api/lessons/{$first->id}")->assertNoContent();
        $this->assertModelMissing($first);
        $this->assertSame(1, $user->lessons()->count());

        $this->deleteJson('/api/lessons')->assertNoContent();
        $this->assertSame(0, $user->lessons()->count());
        $this->assertModelExists($otherLesson);
    }
}
