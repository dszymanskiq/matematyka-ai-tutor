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
        $this->getJson('/api/lessons/1')->assertUnauthorized();
        $this->patchJson('/api/lessons/1')->assertUnauthorized();
        $this->deleteJson('/api/lessons/1')->assertUnauthorized();
        $this->deleteJson('/api/lessons')->assertUnauthorized();
    }

    public function test_starting_a_lesson_records_it_for_the_signed_in_user(): void
    {
        $user = User::factory()->create();
        $otherUser = User::factory()->create();

        $this->actingAs($user, 'web')->postJson('/api/lessons', [
            'user_id' => $otherUser->id,
        ])->assertCreated()->assertJsonPath('id', $user->lessons()->sole()->id);

        $this->assertSame(1, $user->lessons()->count());
        $this->assertSame(0, $otherUser->lessons()->count());
    }

    public function test_a_learner_can_reload_progress_and_retry_a_save_without_overwriting_newer_changes(): void
    {
        $user = User::factory()->create();
        $lesson = $user->lessons()->create();
        $url = "/api/lessons/{$lesson->id}";
        $progress = [
            'board_size' => ['width' => 900, 'height' => 600],
            'edits' => [['tool' => 'pen', 'points' => [['x' => 12, 'y' => 18]]]],
            'history' => [
                ['role' => 'assistant', 'content' => "  Let's start.\n"],
                ['role' => 'user', 'content' => 'Fractions, please.'],
            ],
            'compact' => ['through' => 1, 'summary' => 'The tutor greeted the learner.'],
        ];
        $save = ['version' => 0, 'progress' => $progress];

        $this->actingAs($user, 'web')->getJson($url)
            ->assertOk()
            ->assertHeader('Cache-Control', 'no-store, private')
            ->assertExactJson(['id' => $lesson->id, 'progress' => null, 'version' => 0]);
        $this->patchJson($url, $save)->assertOk()->assertExactJson(['version' => 1]);
        $this->patchJson($url, $save)->assertOk()->assertExactJson(['version' => 1]);
        $this->patchJson($url, [
            'version' => 0,
            'progress' => ['edits' => [], 'history' => []],
        ])->assertConflict();

        $this->getJson($url)->assertOk()->assertExactJson([
            'id' => $lesson->id,
            'progress' => $progress,
            'version' => 1,
        ]);
    }

    public function test_invalid_lesson_progress_is_rejected_before_it_is_saved(): void
    {
        $user = User::factory()->create();
        $lesson = $user->lessons()->create();

        $this->actingAs($user, 'web')->patchJson("/api/lessons/{$lesson->id}", [
            'version' => 0,
            'progress' => [
                'edits' => [],
                'history' => [['role' => 'system', 'content' => 'Invalid lesson message.']],
            ],
        ])->assertUnprocessable()->assertJsonValidationErrors('progress.history.0.role');

        $this->assertNull($lesson->fresh()->progress);
    }

    public function test_a_learner_cannot_manage_another_accounts_lesson(): void
    {
        config(['app.debug' => false]);
        $lesson = User::factory()->create()->lessons()->create();
        $url = "/api/lessons/{$lesson->id}";
        $missingUrl = '/api/lessons/'.($lesson->id + 1);
        $notFound = ['message' => 'Not Found'];

        $this->actingAs(User::factory()->create(), 'web')->getJson($url)
            ->assertNotFound()->assertExactJson($notFound);
        $this->getJson($missingUrl)->assertNotFound()->assertExactJson($notFound);
        $progress = [
            'version' => 0,
            'progress' => ['edits' => [], 'history' => []],
        ];
        $this->patchJson($url, $progress)->assertNotFound()->assertExactJson($notFound);
        $this->patchJson($missingUrl, $progress)->assertNotFound()->assertExactJson($notFound);
        $this->deleteJson($url)->assertNoContent();
        $this->assertModelExists($lesson);
        $this->assertNull($lesson->fresh()->progress);
    }

    public function test_out_of_range_lesson_ids_return_not_found(): void
    {
        $this->actingAs(User::factory()->create(), 'web');
        $url = '/api/lessons/9223372036854775808';

        $this->getJson($url)->assertNotFound();
        $this->patchJson($url)->assertNotFound();
        $this->deleteJson($url)->assertNotFound();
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
            ->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonPath('data.*.id', array_slice(array_reverse($ids), 0, 5))
            ->assertJsonPath('meta.current_page', 1)
            ->assertJsonPath('meta.last_page', 2)
            ->assertJsonPath('links.next', '/api/lessons?page=2');

        $this->getJson('/api/lessons?page=2')
            ->assertOk()
            ->assertJsonPath('data', [[
                'id' => $ids[0],
                'created_at' => $user->lessons()->findOrFail($ids[0])->created_at->toJSON(),
            ]])
            ->assertJsonPath('meta.current_page', 2)
            ->assertJsonPath('links.next', null);
    }

    public function test_single_and_bulk_deletion_are_scoped_to_the_signed_in_user(): void
    {
        $user = User::factory()->create();
        $first = $user->lessons()->create();
        $user->lessons()->create();
        $otherLesson = User::factory()->create()->lessons()->create();

        $this->actingAs($user, 'web')->deleteJson("/api/lessons/{$first->id}")->assertNoContent();
        $this->deleteJson("/api/lessons/{$first->id}")->assertNoContent();
        $this->assertModelMissing($first);
        $this->assertSame(1, $user->lessons()->count());

        $this->deleteJson('/api/lessons')->assertNoContent();
        $this->assertSame(0, $user->lessons()->count());
        $this->assertModelExists($otherLesson);
    }
}
